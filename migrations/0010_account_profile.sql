-- Registration now collects a short learner profile. The learning profile
-- itself stays in progress state; these columns serve the admin panel.
ALTER TABLE users ADD COLUMN grade INTEGER CHECK (grade IS NULL OR grade BETWEEN 7 AND 11);
ALTER TABLE users ADD COLUMN birth_date TEXT CHECK (birth_date IS NULL OR length(birth_date) = 10);
ALTER TABLE users ADD COLUMN referral_source TEXT CHECK (referral_source IS NULL OR length(referral_source) <= 20);
