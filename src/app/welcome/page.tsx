import type { Metadata } from "next";
import Link from "next/link";
import s from "./welcome.module.css";

const CODE = "https://github.com/jnbbest/gawah";
const GUIDE = `${CODE}/blob/main/SETUP.md`;

export const metadata: Metadata = {
  title: { absolute: "Gawah: one shared record of a loan between two people" },
  description: "Gawah is a free, open-source record for loans between friends and family. Both people agree the terms and confirm every payment. It never touches the money.",
};

/** The project's website. Open to everyone, and it never touches the database. */
export default function WelcomePage() {
  return (
    <div className={s.page}>
      <header className={s.hero}>
        <div className={s.wrap}>
          <div className={s.top}>
            <p className={s.brand}>Gawah <span lang="hi">गवाह</span></p>
            <Link href="/sign-in">Sign in</Link>
          </div>
          <h1>Lend to someone you love. Let the record do the awkward part.</h1>
          <p className={s.lead}>Gawah means “witness”. It keeps one shared record of the loans between two people. You both agree the terms, and you both confirm every payment.</p>
          <p className={s.actions}>
            <Link className={s.button} href="/demo">Demo</Link>
            <a href={GUIDE}>Set up your copy</a>
            <a href={CODE}>See the code on GitHub</a>
          </p>
          <p className={s.small}>The demo is a made-up loan. No account is needed.</p>
        </div>
      </header>

      <main>
        <section className={`${s.wrap} ${s.example}`} aria-labelledby="slip-title">
          <div>
            <h2 id="slip-title">Nothing counts until you both say so</h2>
            <p>One person marks a payment. The other confirms it. Only then does the balance change, and the history keeps who did what and when.</p>
            <p>If something was entered wrongly, it is corrected with a new entry, never by quietly editing an old one.</p>
          </div>
          <figure>
            <ol className={s.slip}>
              <li><b>Ravi</b> marked a ₹6,000 payment dated 1 Feb<small>1 Feb, 7:42 pm</small></li>
              <li><b>Asha</b> confirmed it<small>1 Feb, 9:05 pm</small></li>
              <li className={s.total}>Balance <b>₹5,94,000</b><small>The same number on both phones</small></li>
            </ol>
            <figcaption>An example, with made-up names and an interest-free loan of ₹6,00,000.</figcaption>
          </figure>
        </section>

        <section className={s.band}>
          <div className={s.wrap}>
            <h2>How a loan runs</h2>
            <ol className={s.steps}>
              <li><h3>Write the terms</h3><p>Amount, dates, interest or none, and what happens if a payment is missed. You see every instalment before sending anything.</p></li>
              <li><h3>Invite the other person</h3><p>Send a private link that works once. They choose their own password, then accept or suggest changes.</p></li>
              <li><h3>Pay as you normally do</h3><p>By UPI or bank transfer. Mark it in Gawah, and the other person confirms.</p></li>
              <li><h3>Keep your own copy</h3><p>After each confirmed payment, both of you can download the full history.</p></li>
            </ol>
          </div>
        </section>

        <section className={`${s.wrap} ${s.two}`}>
          <div>
            <h2>When life gets in the way</h2>
            <p>You choose the grace period at the start. Within it, a late payment costs nothing extra. After it, interest follows the rule you both accepted, with every sum shown.</p>
            <p>You can also pause, extend, lower or forgive the loan later, if you both agree. A WhatsApp button writes a gentle reminder, and you decide whether to send it.</p>
          </div>
          <div>
            <h2>What it can’t do</h2>
            <p>Gawah never holds or moves money, and it can’t make anyone pay. It isn’t a bank, a promissory note or legal advice. Some Indian states have rules on lending with interest, so read the <Link href="/about">rules and limits</Link> first.</p>
            <p>Each pair hosts their own copy, and whoever hosts it controls its database. That is why both people should keep their downloads.</p>
          </div>
        </section>

        <section className={`${s.wrap} ${s.last}`}>
          <h2>Free, and yours to run</h2>
          <p>There is no company account and no Gawah server. You put your own copy online with free Vercel and Neon plans, using a step-by-step guide. The code is open under the AGPL-3.0 licence.</p>
          <p className={s.actions}><a className={s.button} href={GUIDE}>Read the setup guide</a></p>
        </section>
      </main>

      <footer className={s.wrap}><p>Gawah is open source. <a href={`${CODE}/issues`}>Report a problem</a></p></footer>
    </div>
  );
}
