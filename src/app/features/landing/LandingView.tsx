"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { motion, MotionConfig, useReducedMotion } from "framer-motion";
import { ArrowRight, ClipboardList, Folder, LayoutGrid, MapPin, Send, Users, Wallet } from "lucide-react";
import { HOME_PATH, LOGIN_PATH } from "../../../lib/auth/constants";
import { Logo } from "../login/components/brand-logo";

// Sample content: edit here.
const BRAND = "Post Finance";
const BRANCHES = [
  { name: "Mekelle", x: 205, y: 54, delivered: 1240 },
  { name: "Bahir Dar", x: 160, y: 96, delivered: 1870 },
  { name: "Addis Ababa", x: 190, y: 151, delivered: 3500 },
  { name: "Dire Dawa", x: 257, y: 138, delivered: 960 },
  { name: "Jimma", x: 148, y: 181, delivered: 780 },
  { name: "Hawassa", x: 183, y: 193, delivered: 1420 },
  { name: "Gondar", x: 148, y: 80, delivered: 1130 },
  { name: "Aksum", x: 178, y: 43, delivered: 690 },
  { name: "Semera", x: 238, y: 95, delivered: 540 },
  { name: "Dessie", x: 207, y: 108, delivered: 1010 },
  { name: "Assosa", x: 108, y: 128, delivered: 430 },
  { name: "Nekemte", x: 128, y: 148, delivered: 820 },
  { name: "Adama", x: 215, y: 167, delivered: 1650 },
  { name: "Gambela", x: 92, y: 180, delivered: 390 },
  { name: "Arba Minch", x: 156, y: 218, delivered: 710 },
  { name: "Jijiga", x: 292, y: 156, delivered: 880 },
  { name: "Gode", x: 288, y: 232, delivered: 360 },
];
const TABS = [
  { id: "Overview", icon: LayoutGrid },
  { id: "Programs", icon: ClipboardList },
  { id: "Funds", icon: Wallet },
  { id: "Disbursements", icon: Send },
  { id: "Donors", icon: Folder },
  { id: "Beneficiaries", icon: Users },
] as const;
type Tab = (typeof TABS)[number]["id"];
const ROWS = {
  Programs: [["Program A", "Active · 6 branches"], ["Program B", "Active · 4 branches"], ["Program C", "Planning"]],
  Funds: [["Committed", "ETB 4.3M"], ["Allocated", "ETB 3.6M"], ["Unallocated", "ETB 700K"]],
  Disbursements: [["Completed", "9,770"], ["Pending", "2,630"], ["Total recipients", "12,400"]],
  Donors: [["Program A", "ETB 2.4M committed"], ["Program B", "ETB 1.1M committed"], ["Program C", "ETB 800K committed"]],
  Beneficiaries: [["Registered", "12,400"], ["Received support", "9,770"], ["Needs follow-up", "2,630"]],
};
const OFFERS: { tab: Tab; icon: typeof Users; title: string; body: string; cta: string }[] = [
  { tab: "Overview", icon: LayoutGrid, title: "Distribution dashboard", body: "Compare delivery counts and recipient demographics across post branches.", cta: "Preview dashboard" },
  { tab: "Programs", icon: ClipboardList, title: "Program management", body: "Set up programs, choose the branches they reach, and follow the status of each one.", cta: "Preview programs" },
  { tab: "Funds", icon: Wallet, title: "Fund management", body: "Track committed and allocated money, and see what is still available for each program.", cta: "Preview funds" },
  { tab: "Disbursements", icon: Send, title: "Disbursement management", body: "Prepare payments, follow pending ones, and confirm which recipients were paid.", cta: "Preview disbursements" },
  { tab: "Donors", icon: Folder, title: "Donor management", body: "See who funds each program, how much they’ve committed, and how funds are allocated.", cta: "Preview donors" },
  { tab: "Beneficiaries", icon: Users, title: "Beneficiary tracking", body: "Follow who is registered, who has received support, and where follow-up is still needed.", cta: "Preview beneficiaries" },
];
const STEPS = [
  ["Plan", "Connect donor commitments to program budgets."],
  ["Distribute", "Track disbursements and confirm who received support."],
  ["Report", "Summarize delivery progress for donors and partners."],
];

const rise = { hidden: { opacity: 0, y: 24 }, show: { opacity: 1, y: 0, transition: { duration: 0.6 } } };
const reveal = { initial: "hidden", whileInView: "show", viewport: { once: true, amount: 0.3 }, variants: rise } as const;
const gold = "inline-flex items-center gap-2 rounded-lg bg-[#f7b524] px-5 py-3 font-bold text-[#232763] transition hover:-translate-y-0.5 hover:brightness-105 focus-visible:ring-4 focus-visible:ring-white/50";
const wrap = "mx-auto w-full max-w-[1248px] px-6";

function BranchMap() {
  const reduced = useReducedMotion();
  const [active, setActive] = useState(2);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused || reduced) return;
    const t = setInterval(() => setActive((i) => (i + 1) % BRANCHES.length), 2500);
    return () => clearInterval(t);
  }, [paused, reduced]);

  const current = BRANCHES[active];
  const hub = BRANCHES[2];

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#1c2145]" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="mb-3 flex flex-wrap justify-between gap-2 text-sm">
        <span className="flex items-center gap-2 font-bold"><MapPin size={16} /> Post branch network · {BRANCHES.length} branches</span>
        <span className="font-semibold text-slate-600 dark:text-slate-300">{current.name} · {current.delivered.toLocaleString("en-US")} delivered</span>
      </div>
      <svg viewBox="0 0 450 290" className="w-full rounded-md bg-[#eef2fa] dark:bg-[#11142e]">
        <motion.path
          d="M145 35L170 24L185 34L228 35L268 77L255 108L280 108L275 125L303 151L389 174L323 241L294 241L278 253L253 255L233 250L215 255L205 272L158 252L128 249L126 232L114 230L101 201L65 175L70 164L88 161L90 135L96 115L110 105L123 72L133 70Z"
          className="dark:fill-[#252b59] dark:stroke-[#6873a8]" fill="#dbe3f3" stroke="#8793bd" strokeWidth="1.5"
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.6 }}
        />
        {BRANCHES.map((b) => b !== hub && (
          <motion.line key={b.name} x1={hub.x} y1={hub.y} x2={b.x} y2={b.y} className="dark:stroke-[#8f99d6]" stroke="#6873a8" strokeDasharray="3 6"
            animate={{ strokeDashoffset: [0, -18] }} transition={{ duration: 1.2, repeat: Infinity, ease: "linear" }} />
        ))}
        {BRANCHES.map((b, i) => (
          <motion.g key={b.name} role="button" tabIndex={0} aria-label={`${b.name} branch`} className="cursor-pointer"
            onClick={() => setActive(i)} onFocus={() => { setActive(i); setPaused(true); }} onBlur={() => setPaused(false)}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8 + i * 0.08 }}>
            {i === active && !reduced && (
              <motion.circle cx={b.x} cy={b.y} fill="#f7b524" initial={{ r: 12, opacity: 0.7 }} animate={{ r: 28, opacity: 0 }} transition={{ duration: 1.4, repeat: Infinity }} />
            )}
            <circle className={i === active ? "dark:fill-[#6873d9] dark:stroke-[#aab2ff]" : "dark:fill-[#1c2145] dark:stroke-[#aab2ff]"} cx={b.x} cy={b.y} r="12" fill={i === active ? "#2b2f74" : "#fff"} stroke="#2b2f74" />
            <circle className={i === active ? "dark:fill-[#6873d9]" : ""} cx={b.x} cy={b.y} r="8" fill={i === active ? "#2b2f74" : "#f7b524"} />
            <circle cx={b.x} cy={b.y} r="3" fill={i === active ? "#fff" : "#2b2f74"} />
          </motion.g>
        ))}
        <text x="290" y="203" fontSize="13" fontWeight="700" letterSpacing="2" fill="#4a5587" className="dark:fill-[#aab2ff]">ETHIOPIA</text>
      </svg>
    </div>
  );
}

export default function LandingView({ signedIn, fontClass }: { signedIn: boolean; fontClass: string }) {
  const [tab, setTab] = useState<Tab>("Overview");
  const cta = signedIn
    ? { href: HOME_PATH, label: "Dashboard" }
    : { href: LOGIN_PATH, label: "Sign in" };

  return (
    <MotionConfig reducedMotion="user">
      <main className={`${fontClass} scroll-smooth bg-[#f6f7fb] text-[#1b2347] dark:bg-[#0d1024] dark:text-slate-100`}>
        <div className="relative overflow-hidden bg-gradient-to-br from-[#1f2259] via-[#2c317b] to-[#414797] text-white dark:from-[#0f1130] dark:via-[#171a45] dark:to-[#252a63]">
          {/* rotating rings */}
          <motion.div aria-hidden className="pointer-events-none absolute -right-60 top-40 size-[720px]" animate={{ rotate: 360 }} transition={{ duration: 90, repeat: Infinity, ease: "linear" }}>
            {[0, 70, 140].map((n) => <span key={n} className="absolute rounded-full border border-white/10" style={{ inset: n }} />)}
            <span className="absolute left-1/2 top-0 size-3 rounded-full bg-[#f7b524]" />
          </motion.div>

          <header className="relative border-b border-white/15">
            <nav className={`${wrap} flex items-center justify-between py-4`}>
              <Logo variant="gold" priority className="h-12" />
              <div className="hidden gap-7 font-semibold md:flex">
                <a href="#platform">Platform</a><a href="#offer">What we offer</a><a href="#about">About</a>
              </div>
              <Link href={cta.href} className={gold}>{cta.label} <ArrowRight size={16} /></Link>
            </nav>
          </header>

          <section id="platform" className={`${wrap} relative grid items-center gap-12 py-16 lg:grid-cols-[1fr_1.15fr] lg:py-24`}>
            <motion.div initial="hidden" animate="show" variants={{ show: { transition: { staggerChildren: 0.12 } } }}>
              <motion.p variants={rise} className="inline-block rounded border border-white/30 bg-white/10 px-3 py-1 text-sm font-bold">DFS for NGOs</motion.p>
              <motion.h1 variants={rise} className="mt-6 text-6xl font-bold leading-[1.05] tracking-tight xl:text-7xl">
                See where every <span className="text-[#ffc94a]">birr</span> goes.
              </motion.h1>
              <motion.p variants={rise} className="mt-6 max-w-md text-lg leading-8 text-white/85">
                A fund distribution workspace for NGOs in Ethiopia. Track deliveries through post branches, manage donor commitments, and see who received support.
              </motion.p>
              <motion.div variants={rise} className="mt-8 flex flex-wrap gap-3">
                <Link href={HOME_PATH} className={gold}>Explore the dashboard <ArrowRight size={16} /></Link>
                <a href="#offer" className="rounded-lg border border-white/40 px-5 py-3 font-bold hover:bg-white/10">What we offer</a>
              </motion.div>
              <motion.p variants={rise} className="mt-8 text-white/80">Powered by <b className="text-white">Ethiopost</b></motion.p>
            </motion.div>

            <motion.div initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.7, delay: 0.3 }} className="rounded-2xl bg-[#f6f7fb] p-4 text-[#1b2347] shadow-2xl dark:bg-[#141833] dark:text-slate-100">
              <div className="flex justify-between font-bold">
                <span>DFS workspace</span><span className="rounded bg-[#fdf0c8] px-2 py-0.5 text-sm dark:bg-[#f7b524] dark:text-[#232763]">Sample data</span>
              </div>
              <div className="my-3 flex flex-wrap gap-1 border-b border-slate-200 pb-3 dark:border-white/10">
                {TABS.map(({ id, icon: Icon }) => (
                  <button key={id} type="button" onClick={() => setTab(id)} aria-pressed={tab === id} className={`relative flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-bold ${tab === id ? "text-white" : ""}`}>
                    {tab === id && <motion.span layoutId="tab" className="absolute inset-0 rounded-lg bg-[#2b2f74] dark:bg-[#4a52b0]" />}
                    <Icon size={16} className="relative" /><span className="relative">{id}</span>
                  </button>
                ))}
              </div>
              {tab === "Overview" ? <BranchMap /> : (
                <ul className="space-y-2">
                  {ROWS[tab].map(([k, v]) => (
                    <motion.li key={k} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex justify-between rounded-lg bg-white p-4 dark:bg-[#1c2145]"><span>{k}</span><b>{v}</b></motion.li>
                  ))}
                </ul>
              )}
              <Link href={HOME_PATH} className="mt-3 block rounded-lg bg-[#2b2f74] py-3 text-center font-bold text-white dark:bg-[#4a52b0]">Open delivery dashboard</Link>
            </motion.div>
          </section>
        </div>

        <section id="offer" className={`${wrap} py-20`}>
          <motion.h2 {...reveal} className="text-4xl font-bold tracking-tight md:text-5xl">One view, from funding to delivery.</motion.h2>
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {OFFERS.map(({ tab: t, icon: Icon, title, body, cta: label }) => (
              <motion.article key={title} {...reveal} whileHover={{ y: -6 }} className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-white/10 dark:bg-[#171b3a]">
                <span className="grid size-11 place-items-center rounded-lg bg-[#e7eafc] text-[#2b2f74] dark:bg-[#2a3066] dark:text-[#c3c9ff]"><Icon size={20} /></span>
                <h3 className="mt-8 text-2xl font-bold">{title}</h3>
                <p className="mt-3 leading-7 text-slate-600 dark:text-slate-300">{body}</p>
                <a href="#platform" onClick={() => setTab(t)} className="mt-5 inline-flex items-center gap-2 font-bold text-[#2b2f74] dark:text-[#aab2ff]">{label} <ArrowRight size={16} /></a>
              </motion.article>
            ))}
          </div>
        </section>

        <section id="about" className="border-t border-slate-200 bg-[#ebeff9] dark:border-white/10 dark:bg-[#12152f]">
          <div className={`${wrap} grid gap-12 py-20 lg:grid-cols-2`}>
            <motion.div {...reveal}>
              <h2 className="max-w-md text-4xl font-bold tracking-tight md:text-5xl">Built for teams that deliver aid.</h2>
              <p className="mt-5 max-w-md text-lg leading-8 text-slate-600 dark:text-slate-300">{BRAND} brings program, finance, and field teams into one workspace so they can answer the same questions: what was funded, what was delivered, and who still needs support?</p>
              <Link href={cta.href} className="mt-7 inline-flex items-center gap-2 rounded-lg bg-[#2b2f74] px-5 py-3 font-bold text-white dark:bg-[#4a52b0]">
                {signedIn ? "Go to dashboard" : `Sign in to ${BRAND}`} <ArrowRight size={16} />
              </Link>
            </motion.div>
            <ol className="space-y-3">
              {STEPS.map(([title, body], i) => (
                <motion.li key={title} {...reveal} transition={{ delay: i * 0.1 }} className="flex gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#171b3a]">
                  <span className="grid size-9 shrink-0 place-items-center rounded-md bg-[#fdf0c8] font-bold dark:bg-[#f7b524] dark:text-[#232763]">{i + 1}</span>
                  <span><b className="text-lg">{title}</b><br /><span className="text-slate-600 dark:text-slate-300">{body}</span></span>
                </motion.li>
              ))}
            </ol>
          </div>
        </section>

        <footer className="bg-[#232763] dark:bg-[#090b1c]">
          <div className={`${wrap} flex flex-wrap items-center justify-between gap-4 py-7`}>
            <Logo variant="gold" className="h-12" /><span className="text-white/80">Powered by <b className="text-white">Ethiopost</b></span>
          </div>
        </footer>
      </main>
    </MotionConfig>
  );
}