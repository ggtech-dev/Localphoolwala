-- Express ("as soon as possible") delivery switched off while one person prepares and delivers.
-- The owner can switch it on again in Admin → Settings → Hours & order limits.
-- Also: the Delivery queue's "Now" list holds orders due within 4 hours (changeable there too).
UPDATE settings
   SET value = value || '{"asap_enabled": false}'::jsonb || CASE WHEN value ? 'queue_now_hours' THEN '{}'::jsonb ELSE '{"queue_now_hours": 4}'::jsonb END
 WHERE key = 'ordering';
