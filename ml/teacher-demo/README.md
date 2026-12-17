# Teacher demo: Smart Agricultural Climate Risk Visualization ML

## Start it

Double-click **`START-ML-TEACHER-DEMO.bat`** in the project root. The first run creates a private Python environment for this demo and installs the pinned packages; internet access is needed for that one-time setup. When JupyterLab opens, open `Smart_AgriClimate_ML_Demo.ipynb` if it is not already selected, then choose **Run → Run All Cells**.

You can also start JupyterLab from this folder with the demo environment activated:

```powershell
.\.venv\Scripts\Activate.ps1
python -m jupyter lab .\Smart_AgriClimate_ML_Demo.ipynb --notebook-dir=.
```

Press Ctrl+C in the launcher window to stop JupyterLab.

## What the demo contains

- A fitted Bengaluru Rural / Hoskote historical yield-index Random Forest, its held-out observations, a baseline comparison, plots, and a model feature-importance illustration.
- A fitted India-wide Extra Trees yield model, one saved 2019 example prediction, rolling-validation metrics, and baseline comparison.
- Saved evaluation metadata for the district crop association classifier.
- A mentor-ready explanation and explicit limitations.

The copied files under `data/` keep this presentation independent of website API keys and live services. Refresh the copies after model retraining if you want the notebook to show newer results.

## What to say accurately

Present the India-wide model first: it has **log-relative-yield R² 0.5647** on 15,443 held-out 2019 records. Its RMSE is 0.4404 versus 0.6689 baseline; MAE is 0.2841 versus 0.4929. All three 2016–2018 rolling-validation folds beat baseline RMSE. It uses the previous observed yield for the same district/crop/season/unit, so it is a one-step estimate that requires this prior input. It is not a multi-year forecast and is not connected to the website.

Then mention the separate Bengaluru Rural pilot: its 292 training and 80 holdout records produce R² 0.0859. It uses Hoskote daily climate and a different yield-index target; the two R² values are **not directly comparable**. Describe it as a weaker regional experiment, not the India model.

The India-wide model used the supplied production CSV, monthly NASA POWER weather, and master workbook district crosswalk. It joined 132,474 outcomes with complete weather and evaluated 15,443 in 2019. The saved estimator was fit on a 15,000-row sample of 116,839 eligible training rows. SoilGrids was excluded from features because coverage was about 33.22%. The crop-requirements workbook is for crop screening/association, not observed yield labels.

The district association model estimates whether a crop appears in an undocumented workbook's district major-crop list. It is not crop suitability. The notebook has its evaluation report but not that model's fitted classifier artifact. The India-wide yield model artifact included here is for local demonstration only; it is not connected to live website predictions.

The notebook shows impurity-based forest feature importance, **not SHAP**. Neither the website's rule-based crop screen nor its illustrative explanation bars should be described as outputs of the Bengaluru yield model. The experiments establish no causal effect or certified agronomic recommendation.

## Contents

```text
ml/teacher-demo/
  Smart_AgriClimate_ML_Demo.ipynb
  requirements-demo.txt
  data/
    bengaluru-rural-yield.joblib
    pilot-test-observations.csv
    pilot-model.json
    district-model-evaluation.json
    india-yield-evaluation-only.joblib
    india-yield-evaluation.json
    india-yield-example.csv
```
