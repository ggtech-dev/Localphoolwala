import { Link } from 'react-router-dom';
import { useApp } from '../store.jsx';
import { PoojaCards, Bi } from './PoojaPrice.jsx';

const TXT = {
  title: { en: '🎉 Events & big poojas', te: '🎉 వేడుకలు & పెద్ద పూజలు' },
  intro: {
    en: 'Weddings, functions, temple and home poojas. Make your list — the shop sends you a price, you can bargain, and your order is placed only when you accept.',
    te: 'పెళ్లిళ్లు, శుభకార్యాలు, గుడి మరియు ఇంటి పూజలు. మీ లిస్ట్ పంపండి — షాప్ ధర చెబుతుంది, మీరు బేరం చేయవచ్చు, మీరు ఒప్పుకుంటేనే ఆర్డర్ అవుతుంది.',
  },
  choose: { en: 'Choose a ready-made list, or make your own', te: 'రెడీ లిస్ట్ ఎంచుకోండి, లేదా మీ సొంత లిస్ట్ చేయండి' },
};

// Events & big poojas: every price talk (weddings, functions, Padi Pooja, vratham …) goes through
// "make your list → shop sends a price → bargain → accept = order" (pages/PoojaPrice.jsx).
export default function EventPlanner() {
  const { config } = useApp();
  const wa = (config?.store?.support_whatsapp || '').replace(/\D/g, '');
  return (
    <div className="container page">
      <div className="page-head">
        <h1><Bi text={TXT.title} /></h1>
        <Bi text={TXT.intro} as="p" className="muted" />
      </div>
      <PoojaCards withCustom heading={TXT.choose} />
      <section className="card pad how-bargain">
        {wa && (
          <p className="small">
            📷 Have a photo of the decoration you like? <a href={`https://wa.me/${wa}?text=${encodeURIComponent('Hello, I am sending a decoration photo for my event price request.')}`} target="_blank" rel="noreferrer">Send it on WhatsApp</a> and mention your request number.
            <span className="bi-2" lang="te">మీకు నచ్చిన డెకరేషన్ ఫోటో ఉందా? WhatsAppలో పంపండి, మీ రిక్వెస్ట్ నంబర్ చెప్పండి.</span>
          </p>
        )}
        <p className="small muted">
          Already sent a list? See it in <Link to="/orders">My orders</Link>.
          <span className="bi-2" lang="te">ఇప్పటికే లిస్ట్ పంపారా? "My orders"లో చూడండి.</span>
        </p>
      </section>
    </div>
  );
}
