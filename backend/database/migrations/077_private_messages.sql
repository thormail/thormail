-- The messages of ThorMail itself can have a code that gives access to an account, so nobody can read them in the dashboard or the API.
ALTER TABLE email_queue ADD COLUMN is_private boolean NOT NULL DEFAULT false;
