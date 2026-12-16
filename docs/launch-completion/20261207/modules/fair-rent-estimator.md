# Fair Rent Estimator

Web and Android compare published rents by locality, bedrooms and furnishing. The result names its locality or zone, lists the sample count, and labels the median and middle 50% range as asking rents. An optional quoted price can be compared with the range. The furnishing fallback and insufficient-data states are explicit.

Calculations use every eligible published listing in the last 365 days and exclude unpublished, old, deleted and inaccessible inventory-backed records. The tenant tools suite passed all 10 cases, including duplicates at a price point, furnishing thresholds, excluded listings and insufficient samples. Workspace typechecks passed. Combined Web and Android visual review is pending.
