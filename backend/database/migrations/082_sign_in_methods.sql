-- More ways to sign in: a second step with the codes of an authenticator app, and passkeys.

-- The secret of the app, encrypted with ENCRYPTION_KEY. It is used only after it gave one right code (two_step_since).
-- The last step that was used, so one code cannot be used twice.
ALTER TABLE users
    ADD COLUMN two_step_secret_enc text,
    ADD COLUMN two_step_since timestamptz,
    ADD COLUMN two_step_last_step bigint;

-- Codes to sign in without the app, each one once. Only their hash is saved.
CREATE TABLE recovery_codes (
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    code_hash bytea NOT NULL,
    used_at timestamptz,
    PRIMARY KEY (user_id, code_hash)
);

CREATE TABLE passkeys (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- The id that the authenticator gives, in base64url.
    credential_id text NOT NULL UNIQUE,
    public_key bytea NOT NULL,
    sign_count bigint NOT NULL DEFAULT 0,
    transports text[] NOT NULL DEFAULT '{}',
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    created_at timestamptz NOT NULL DEFAULT NOW(),
    last_used_at timestamptz
);
CREATE INDEX idx_passkeys_user ON passkeys (user_id);

-- The challenge of a passkey is answered once, in a few minutes.
CREATE TABLE passkey_challenges (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    user_id uuid REFERENCES users (id) ON DELETE CASCADE,
    purpose text NOT NULL CHECK (purpose IN ('register', 'sign_in')),
    challenge text NOT NULL,
    expires_at timestamptz NOT NULL
);
CREATE INDEX idx_passkey_challenges_expires_at ON passkey_challenges (expires_at);

-- Ending the sessions of a user changes this number, and a token with another number stops working at once. The time of
-- the change did the same before, but a token made in the same second still worked. The tokens of today have no number,
-- which counts as 0, so they keep working, except for the people who ended their sessions in the last day.
ALTER TABLE users ADD COLUMN session_version integer NOT NULL DEFAULT 0;
UPDATE users SET session_version = 1 WHERE sessions_valid_from > NOW() - INTERVAL '1 day';
ALTER TABLE users DROP COLUMN sessions_valid_from;
