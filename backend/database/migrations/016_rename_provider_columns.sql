-- Rename type to identifier in email_providers_config
ALTER TABLE email_providers_config RENAME COLUMN type TO identifier;

-- Rename provider_type to provider_identifier in provider_stats
ALTER TABLE provider_stats RENAME COLUMN provider_type TO provider_identifier;

-- Rename provider_type to provider_identifier in email_queue
ALTER TABLE email_queue RENAME COLUMN provider_type TO provider_identifier;
