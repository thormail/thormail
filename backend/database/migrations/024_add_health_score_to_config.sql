-- Migration: Add health_score to email_providers_config
-- Description: Adds a health_score column to track real-time provider health (0-100).

ALTER TABLE email_providers_config ADD COLUMN health_score INT DEFAULT 100;

COMMENT ON COLUMN email_providers_config.health_score IS 'Real-time health score (0-100) calculated based on success rate and EMA.';
