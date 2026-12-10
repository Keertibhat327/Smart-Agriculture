const MAX_MESSAGES = 12;
const MAX_MESSAGE_LENGTH = 1500;
const MAX_CONTEXT_LENGTH = 9000;
const DEFAULT_MODEL = "gemini-3.8-flash";

export class ChatRequestError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function createAgriChatReply(body, apiKey, model = DEFAULT_MODEL) {
  if (!apiKey) throw new ChatRequestError("AI chat is not configured. Set GEMINI_API_KEY in the server environment.", 503);
  const messages = body?.messages;
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > MAX_MESSAGES) {
    throw new ChatRequestError(`Send between 1 and ${MAX_MESSAGES} recent messages.`);
  }
  const safeMessages = messages.map(message => {
    if (!message || !["user", "assistant"].includes(message.role) || typeof message.content !== "string") {
      throw new ChatRequestError("The chat message format is invalid.");
    }
    const content = message.content.trim();
    if (!content || content.length > MAX_MESSAGE_LENGTH) {
      throw new ChatRequestError(`Each message must be between 1 and ${MAX_MESSAGE_LENGTH} characters.`);
    }
    return { role: message.role === "user" ? "user" : "model", parts: [{ text: content }] };
  });
  if (messages.at(-1)?.role !== "user") throw new ChatRequestError("A new user question is required.");

  let context = "No area is selected. Ask a general agriculture question or have the user select an area.";
  if (body.context != null) {
    const serialized = JSON.stringify(body.context);
    if (serialized.length > MAX_CONTEXT_LENGTH) throw new ChatRequestError("The selected-area context is too large.");
    context = serialized;
  }

  const instructions = [
    "You are the Smart AgriClimate project assistant for Indian farmers and students.",
    "Use the supplied selected-area context when relevant. Treat its source and dataMode fields as authoritative about data quality.",
    "Do not invent measurements, crop suitability scores, local observations, or citations. Distinguish observed weather, mapped soil estimates, workbook requirements, rules-based screening, and model estimates.",
    "If key facts such as soil test, crop variety, irrigation access, sowing date, or current forecast are missing, say so and ask a focused follow-up or give conditional options.",
    "Give concise, practical guidance in plain language. Avoid exact pesticide/fertilizer prescriptions without verified local diagnosis. Encourage checking with the local Krishi Vigyan Kendra or an agronomist for high-impact decisions.",
    "The project is a screening aid, not a certified agronomic service. Never claim this is a field inspection or a validated yield forecast.",
    `Selected area and available project data (JSON):\n${context}`,
  ].join(" ");

  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: instructions }] },
      contents: safeMessages,
      generationConfig: { maxOutputTokens: 650, temperature: 0.4 },
    }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const code = payload?.error?.status;
    let message = "Gemini could not answer right now. Try again shortly.";
    if (response.status === 400 || response.status === 401) {
      message = "Gemini rejected the API key or request. Check GEMINI_API_KEY and its API restrictions, then restart the app.";
    } else if (response.status === 403) {
      message = "This Gemini API key or project does not have permission for the request. Check the Google AI Studio project and key restrictions.";
    } else if (response.status === 429 || code === "RESOURCE_EXHAUSTED") {
      message = "Gemini API quota or rate limit reached. Check the project's Gemini API quota and try again later.";
    } else if (response.status === 404) {
      message = `Gemini model “${model}” is unavailable. Check GEMINI_MODEL and the models enabled for this key.`;
    }
    throw new ChatRequestError(message, response.status >= 500 ? 502 : response.status);
  }
  const payload = await response.json();
  const answer = payload.candidates?.[0]?.content?.parts
    ?.map(part => part.text)
    .filter(text => typeof text === "string")
    .join("\n");
  if (typeof answer !== "string" || !answer.trim()) {
    throw new ChatRequestError("Gemini returned no text answer. Please try again.", 502);
  }
  return answer.trim();
}

export default async function handler(request, response) {
  response.setHeader("Cache-Control", "no-store");
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return response.status(405).json({ error: "Method not allowed." });
  }
  try {
    const answer = await createAgriChatReply(request.body, process.env.GEMINI_API_KEY, process.env.GEMINI_MODEL);
    return response.status(200).json({ answer });
  } catch (error) {
    const status = error instanceof ChatRequestError ? error.status : 500;
    const message = error instanceof ChatRequestError ? error.message : "The Gemini service is temporarily unavailable.";
    return response.status(status).json({ error: message });
  }
}
