// Home page advertisement banners (same text, colours and god pictures as the original LocalPhoolwala shop).
// Each banner shows only between starts_on and ends_on (India time). The small round photos are taken
// from the flowers of `category` that shops near the customer sell today.
export const HOME_BANNERS = [
  {
    id: 'karthika-2026',
    title: 'Karthika Masam — Flowers for Lord Shiva',
    title_te: 'కార్తీక మాసం — శివయ్యకు పూలు',
    subtitle: 'Bilva (maredu) leaves, lotus, jasmine & white chamanthi for Karthika Somavaram and Pournami pooja — fresh every morning',
    subtitle_te: 'కార్తీక సోమవారం, పౌర్ణమి పూజకు మారేడు దళాలు, తామర, మల్లె, తెల్ల చామంతి — ప్రతి ఉదయం తాజాగా',
    cta_label: 'Order for Shiva pooja',
    category: 'karthika-shiva-pooja',
    theme: 'maroon',
    deity_image: '/media/deity/lord-shiva.webp',
    starts_on: '2026-11-10',
    ends_on: '2026-12-09',
  },
  {
    id: 'ayyappa-2026',
    title: 'Lord Ayyappa Season Flowers',
    title_te: 'అయ్యప్ప స్వామి సీజన్ పూలు',
    subtitle: 'Tulasi mala, jasmine, marigold & lotus garlands for Swamy pooja — fresh every morning',
    subtitle_te: 'స్వామి పూజకు తులసి మాల, మల్లె, బంతి, తామర దండలు — ప్రతి ఉదయం తాజాగా',
    cta_label: 'Order for Swamy pooja',
    category: 'god-seasonal-flowers',
    theme: 'night',
    deity_image: '/media/deity/lord-ayyappa.webp',
    starts_on: '2026-11-15',
    ends_on: '2027-01-20',
  },
];

/** Banners showing today (India date) */
export function activeBanners(now = new Date()) {
  const today = new Date(now.getTime() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  return HOME_BANNERS.filter((b) => b.starts_on <= today && today <= b.ends_on);
}
