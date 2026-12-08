-- Migration 017: Update Module Identifiers to format 'author:package-name'

DO $$
DECLARE
    mod_record RECORD;
    new_key TEXT;
    norm_author TEXT;
BEGIN
    FOR mod_record IN SELECT * FROM installed_modules LOOP
        -- Extract author and normalize it
        norm_author := LOWER(REGEXP_REPLACE(
            COALESCE(mod_record.metadata->>'author', 'unknown'),
            '[^a-zA-Z0-9]', '-', 'g'
        ));
        
        -- New adapter key format
        new_key := norm_author || ':' || mod_record.adapter_key;
        
        -- Update related configuration identifiers (including variants like _2, _3...)
        UPDATE email_providers_config 
        SET identifier = new_key
        WHERE identifier = mod_record.adapter_key;
        
        UPDATE email_providers_config 
        SET identifier = new_key || SUBSTRING(identifier FROM LENGTH(mod_record.adapter_key) + 1)
        WHERE identifier LIKE mod_record.adapter_key || '_%';

        -- Update the module record itself
        UPDATE installed_modules 
        SET adapter_key = new_key 
        WHERE id = mod_record.id;
        
        RAISE NOTICE 'Updated module %: % -> %', mod_record.package_name, mod_record.adapter_key, new_key;
    END LOOP;
END $$;
