import { Link } from 'react-router-dom';
import { useApp } from '../store.jsx';
import { PoojaCards } from './PoojaPrice.jsx';

// Events & big poojas: every price talk (weddings, functions, Padi Pooja, vratham …) goes through
// "make your list → shop sends a price → bargain → accept = order" (pages/PoojaPrice.jsx).
export default function EventPlanner() {
  const { config } = useApp();
  const wa = (config?.store?.support_whatsapp || '').replace(/\D/g, '');
  return (
    <div className="container page">
      <div className="page-head">
        <h1>🎉 Events &amp; big poojas</h1>
        <p className="muted">Weddings, functions, temple and home poojas. Make your list — the shop sends you a price, you can bargain, and your order is placed only when you accept.</p>
      </div>
      <PoojaCards withCustom heading="Choose a ready-made list, or make your own" />
      <section className="card pad how-bargain">
        <h2 className="h3">How the price works</h2>
        <ol>
          <li><strong>Send your list</strong> — flowers, fruits, garlands, decoration, with the date and place.</li>
          <li><strong>The shop sends a price</strong> — usually within a few hours. You see every item price.</li>
          <li><strong>Bargain if you like</strong> — you can offer your own price two times (not below 70 % of the shop's price). The shop may answer with a <strong>🔒 final price</strong>.</li>
          <li><strong>Accept</strong> — your order is placed at that price. Pay cash on delivery. Or cancel — nothing is booked.</li>
        </ol>
        {wa && <p className="small">Have a photo of the decoration you like? <a href={`https://wa.me/${wa}?text=${encodeURIComponent('Hello, I am sending a decoration photo for my event price request.')}`} target="_blank" rel="noreferrer">Send it on WhatsApp</a> and mention your request number.</p>}
        <p className="small muted">Already sent a list? See it in <Link to="/orders">My orders</Link>.</p>
      </section>
    </div>
  );
}
