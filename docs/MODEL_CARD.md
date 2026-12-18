# Model card: Iris v7

## What it does
Iris v7 looks at a colour or grayscale photo of the eye fundus (retina) and estimates the probability of signs of 8 conditions:
diabetic retinopathy (including referable), glaucoma, age-related macular degeneration, pathological myopia, drusen, retinal vein occlusion and retinitis.
For each finding it shows a score, a decision threshold and a heatmap of the image area the model relied on.

## Intended use
Screening support in clinics without a fundus camera or an ophthalmologist. A doctor reviews every result and makes the final decision.
**Not a medical device and not a diagnosis.**

## Model and data
- Architecture: ConvNeXt-Tiny image classifier, multi-label
- Data: about 21,000 fundus images from 11 public datasets (see `DATASETS.md`), split into training, validation and test sets
- A separate dataset from another clinic is held out as an external test

## Performance
On held-out test images the model reaches a high average ROC-AUC across conditions (above 0.95), both on the internal test set and on the external dataset.
Results are weaker for rare conditions with few examples (drusen, retinitis).

## Limitations
- Trained on public datasets from other countries; not yet validated on patients in Kazakhstan.
- May give false alarms on photos from cameras it has not seen, and on conditions outside its 8 classes.
- Decision thresholds should be recalibrated on clinic data before routine use.
- Photo quality strongly affects results; the app warns when an image does not look like a fundus photo.

## Next steps
Recalibration and validation on images from partner clinics, more data for rare conditions, and adding hypertensive retinopathy.
