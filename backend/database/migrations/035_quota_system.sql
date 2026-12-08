-- Migration: 035_quota_system.sql
-- Description: Adds monthly quota tracking columns and reservation table for distributed workers

-- 1. Add ID and Quota columns to email_providers_config
-- We add 'id' as a convenience UUID for referencing config rows in the reservation table.
ALTER TABLE email_providers_config
ADD COLUMN IF NOT EXISTS id UUID DEFAULT uuidv7() UNIQUE,
ADD COLUMN IF NOT EXISTS quota_usage INT DEFAULT 0,
ADD COLUMN IF NOT EXISTS monthly_quota INT DEFAULT 0,
ADD COLUMN IF NOT EXISTS quota_reset_day INT DEFAULT 1;

-- 2. Create quota_reservations table
CREATE TABLE IF NOT EXISTS quota_reservations (
    id UUID PRIMARY KEY DEFAULT uuidv7(),
    adapter_config_id UUID NOT NULL REFERENCES email_providers_config(id) ON DELETE CASCADE,
    worker_id UUID NOT NULL, -- Logical ID of the worker process (from .worker.lock)
    amount INT NOT NULL CHECK (amount > 0),
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Index for fast lookup of active reservations by worker or adapter
CREATE INDEX IF NOT EXISTS idx_quota_reservations_worker ON quota_reservations(worker_id);
CREATE INDEX IF NOT EXISTS idx_quota_reservations_adapter ON quota_reservations(adapter_config_id);
CREATE INDEX IF NOT EXISTS idx_quota_reservations_expiry ON quota_reservations(expires_at);
