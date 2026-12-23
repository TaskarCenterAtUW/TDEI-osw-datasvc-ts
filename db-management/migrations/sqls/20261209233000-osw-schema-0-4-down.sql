ALTER TABLE content.extension_polygon DROP COLUMN IF EXISTS shelter_type;
ALTER TABLE content.extension_polygon DROP COLUMN IF EXISTS amenity;
ALTER TABLE content.extension_polygon DROP COLUMN IF EXISTS natural;

ALTER TABLE content.extension_line DROP COLUMN IF EXISTS natural;

ALTER TABLE content.extension_point DROP COLUMN IF EXISTS natural;
ALTER TABLE content.extension_point DROP COLUMN IF EXISTS shelter_type;
ALTER TABLE content.extension_point DROP COLUMN IF EXISTS public_transport;
ALTER TABLE content.extension_point DROP COLUMN IF EXISTS man_made;
