-- Customer support number shown in all apps: +91 98858 12813 (was +91 86886 87412).
-- Only replaces the old number, so a number head office set by hand is kept.
UPDATE platform_settings SET value = '"+91 98858 12813"'
 WHERE key = 'support_phone' AND regexp_replace(value::text, '\D', '', 'g') IN ('918688687412', '8688687412');
