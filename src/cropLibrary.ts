export interface CropRequirement {
  cropId: string;
  crop: string;
  category: string;
  season: string;
  durationDays: { min: number | null; max: number | null };
  temperatureC: { minimum: number | null; optimum: { min: number | null; max: number | null }; maximum: number | null };
  rainfallMm: { minimum: number | null; optimum: { min: number | null; max: number | null }; maximum: number | null };
  humidityPct: { min: number | null; max: number | null };
  soilPh: { min: number | null; max: number | null };
  preferredSoilTexture: string;
  elevationM: { min: number | null; max: number | null };
  frostTolerance: string;
  droughtTolerance: string;
  waterloggingTolerance: string;
  chillHours: { min: number | null; max: number | null };
  majorProducingStates: string[];
}

export interface CropRequirementCatalog {
  source: string;
  status: string;
  cropCount: number;
  crops: CropRequirement[];
}

export async function loadCropRequirementCatalog(signal?: AbortSignal): Promise<CropRequirementCatalog> {
  const response = await fetch("./data/crop-requirements.json", { signal });
  if (!response.ok) throw new Error("The crop learning catalogue could not be loaded.");
  return response.json() as Promise<CropRequirementCatalog>;
}
