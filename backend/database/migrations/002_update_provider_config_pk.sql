-- Migration: Update email_providers_config PK and remove type check

-- 1. Remove the old primary key
ALTER TABLE email_providers_config DROP CONSTRAINT email_providers_config_pkey;

-- 2. Add the new primary key (workspace_id, type)
ALTER TABLE email_providers_config ADD PRIMARY KEY (workspace_id, type);

-- 3. Remove the type check constraint to allow any adapter type defined in code
DO $$ 
BEGIN 
    EXECUTE 'ALTER TABLE email_providers_config DROP CONSTRAINT ' || 
    (SELECT constraint_name 
     FROM information_schema.constraint_column_usage 
     WHERE table_name = 'email_providers_config' AND column_name = 'type' 
     LIMIT 1);
EXCEPTION 
    WHEN others THEN NULL; 
END $$;
