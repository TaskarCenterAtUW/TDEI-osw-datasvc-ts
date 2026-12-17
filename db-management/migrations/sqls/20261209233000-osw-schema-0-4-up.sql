-- Identifying columns for OSW schema 0.4 entities (and 0.3 natural features)
-- so tag-quality filters can select the matching rows.

ALTER TABLE content.extension_point
ADD COLUMN IF NOT EXISTS man_made character varying GENERATED ALWAYS AS ((feature->'properties'->>'man_made')::text) STORED;

ALTER TABLE content.extension_point
ADD COLUMN IF NOT EXISTS public_transport character varying GENERATED ALWAYS AS ((feature->'properties'->>'public_transport')::text) STORED;

ALTER TABLE content.extension_point
ADD COLUMN IF NOT EXISTS shelter_type character varying GENERATED ALWAYS AS ((feature->'properties'->>'shelter_type')::text) STORED;

ALTER TABLE content.extension_point
ADD COLUMN IF NOT EXISTS natural character varying GENERATED ALWAYS AS ((feature->'properties'->>'natural')::text) STORED;

ALTER TABLE content.extension_line
ADD COLUMN IF NOT EXISTS natural character varying GENERATED ALWAYS AS ((feature->'properties'->>'natural')::text) STORED;

ALTER TABLE content.extension_polygon
ADD COLUMN IF NOT EXISTS natural character varying GENERATED ALWAYS AS ((feature->'properties'->>'natural')::text) STORED;

ALTER TABLE content.extension_polygon
ADD COLUMN IF NOT EXISTS amenity character varying GENERATED ALWAYS AS ((feature->'properties'->>'amenity')::text) STORED;

ALTER TABLE content.extension_polygon
ADD COLUMN IF NOT EXISTS shelter_type character varying GENERATED ALWAYS AS ((feature->'properties'->>'shelter_type')::text) STORED;
