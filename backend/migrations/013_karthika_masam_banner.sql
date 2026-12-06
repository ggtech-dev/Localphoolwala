-- Home banner: Karthika Masam — flowers for Lord Shiva (Karthika Somavaram, Karthika Pournami, deepams).
-- Karthika Masam 2026: 10 Nov – 9 Dec (the day after Deepavali to the next amavasya). The owner can change the
-- dates, text and photos in Admin → Home banners. Added only once (skipped if a banner with this title exists).
INSERT INTO home_banners (title, title_te, subtitle, subtitle_te, cta_label, link_url, images, theme, starts_on, ends_on, sort_order)
SELECT 'Karthika Masam — Flowers for Lord Shiva',
       'కార్తీక మాసం — శివయ్యకు పూలు',
       'Bilva (maredu) leaves, lotus, jasmine & white chamanthi for Karthika Somavaram and Pournami pooja — fresh every morning',
       'కార్తీక సోమవారం, పౌర్ణమి పూజకు మారేడు దళాలు, తామర, మల్లె, తెల్ల చామంతి — ప్రతి ఉదయం తాజాగా',
       'Order for Shiva pooja',
       '/flowers/god-seasonal-flowers',
       '["/uploads/products/flowers-garlands/bilva-leaves.webp", "/uploads/products/flowers-loose/lotus-tamara.webp", "/uploads/products/flowers-garlands/jasmine-malle-string.webp", "/uploads/products/flowers-loose/chrysanthemum-chamanthi-loose.webp"]'::jsonb,
       'maroon', DATE '2026-11-10', DATE '2026-12-09', -1
WHERE NOT EXISTS (SELECT 1 FROM home_banners WHERE title = 'Karthika Masam — Flowers for Lord Shiva');
