import { useEffect, useMemo, useState } from 'react'
import jsPDF from 'jspdf'
import { supabase, supabaseReady } from './supabase'
import './App.css'

type Athlete = {
  id: string
  name: string
  maa: string
  email?: string
  age?: number
  height_cm?: number
  weight_kg?: number
  pb_5k?: number
  pb_10k?: number
  pb_hm?: number
  pb_m?: number
  tempo_pace?: string
  goals?: string
  notes?: string
}

type RaceResult = {
  id: string
  athlete_id: string
  date: string
  event: string
  distance_km: number
  time: number
  notes?: string
}

type Plan = {
  id: string
  athlete_id: string
  start_date: string
  end_date: string
  paid: boolean
  observations?: string
  vdot: number
  weeks: any[]
  created_at?: string
}

const tabs = ['Προπονητική καρτέλα', 'Αθλητές', 'Τακτική αγώνα', 'Πίνακες & πρόβλεψη']

function App() {
  const [screen, setScreen] = useState<'home' | 'coach' | 'athlete'>('home')
  const [coachSession, setCoachSession] = useState(false)
  const [athleteData, setAthleteData] = useState<any>(null)
  const [activeTab, setActiveTab] = useState(0)
  const [athletes, setAthletes] = useState<Athlete[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [plans, setPlans] = useState<Plan[]>([])
  const [dark, setDark] = useState(() => localStorage.getItem('runatomy-theme') !== 'light')
  const [maaInput, setMaaInput] = useState('')
  const [notice, setNotice] = useState('')
  const [newAthleteOpen, setNewAthleteOpen] = useState(false)
  const [athleteError, setAthleteError] = useState('')
  const [savingAthlete, setSavingAthlete] = useState(false)
  const [intervalAdjust, setIntervalAdjust] = useState(0)
  const [editMaaOpen, setEditMaaOpen] = useState(false)
  const [raceResults, setRaceResults] = useState<RaceResult[]>([])
  const [draftWeeks, setDraftWeeks] = useState<any[]>([])

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('runatomy-theme', dark ? 'dark' : 'light')
  }, [dark])

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setCoachSession(Boolean(data.session)))
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setCoachSession(Boolean(session))
      if (session) setScreen('coach')
    })
    return () => listener.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!coachSession || !supabase) return
    loadAthletes()
  }, [coachSession])

  async function loadAthletes() {
    if (!supabase) return
    const { data, error } = await supabase.from('athletes').select('*').order('name')
    if (error) {
      setNotice(`Δεν φορτώθηκαν οι αθλητές: ${error.message}`)
      return
    }
    setAthletes(data || [])
  }

  async function loadPlans(athleteId: string) {
    if (!supabase) return
    const { data, error } = await supabase
      .from('plans')
      .select('*')
      .eq('athlete_id', athleteId)
      .order('start_date', { ascending: false })
    if (error) {
      setNotice(`Δεν φορτώθηκαν τα προγράμματα: ${error.message}`)
      return
    }
    setPlans(data || [])
  }

  useEffect(() => {
    if (selectedId) {
      loadPlans(selectedId)
      loadRaceResults(selectedId)
    }
  }, [selectedId])

  async function loadRaceResults(athleteId: string) {
    if (!supabase) return
    const { data, error } = await supabase
      .from('race_results')
      .select('*')
      .eq('athlete_id', athleteId)
      .order('date', { ascending: false })
    if (error) setNotice(`Δεν φορτώθηκε το ιστορικό αγώνων: ${error.message}`)
    else setRaceResults(data || [])
  }

  const selected = athletes.find((a) => a.id === selectedId)
  const currentPlan = plans[0]

  useEffect(() => {
    if (currentPlan?.weeks?.length) setDraftWeeks(currentPlan.weeks)
  }, [currentPlan?.id])

  async function coachLogin(email: string, password: string) {
    if (!supabase) return
    setNotice('')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setNotice(error.message)
  }

  async function athleteLogin() {
    if (!supabase) return
    setNotice('')
    const token = maaInput.trim().toUpperCase()
    if (!/^MAA-ZP-[A-Z0-9]{10}$/.test(token)) {
      setNotice('Μη έγκυρος προσωπικός κωδικός ΜΑΑ.')
      return
    }
    const { data, error } = await supabase.rpc('athlete_public_view', { p_ma_a: token })
    if (error) setNotice('Δεν βρέθηκε αθλητής ή ο κωδικός δεν είναι έγκυρος.')
    else {
      setAthleteData(data)
      setScreen('athlete')
    }
  }

  async function createAthlete(form: FormData) {
    if (!supabase) return
    setAthleteError('')
    setSavingAthlete(true)
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser()
      if (authError) throw authError
      if (!auth.user) throw new Error('Η συνεδρία προπονητή δεν είναι ενεργή. Συνδέσου ξανά.')
      const name = String(form.get('name') || '').trim()
      if (!name) throw new Error('Συμπλήρωσε το ονοματεπώνυμο του αθλητή.')
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
      let suffix = ''
      const randomBytes = crypto.getRandomValues(new Uint8Array(10))
      for (const byte of randomBytes) suffix += chars[byte % chars.length]
      const payload = {
        coach_id: auth.user.id,
        name,
        email: String(form.get('email') || '').trim() || null,
        age: Number(form.get('age')) || null,
        height_cm: Number(form.get('height')) || null,
        weight_kg: Number(form.get('weight')) || null,
        pb_5k: Number(form.get('pb5')) || null,
        pb_10k: Number(form.get('pb10')) || null,
        pb_hm: Number(form.get('pbhm')) || null,
        pb_m: Number(form.get('pbm')) || null,
        tempo_pace: String(form.get('tempo') || '').trim() || null,
        goals: String(form.get('goals') || '').trim() || null,
        notes: String(form.get('privateNotes') || '').trim() || null,
        maa: `MAA-ZP-${suffix}`,
      }
      const { data: created, error } = await supabase
        .from('athletes')
        .insert(payload)
        .select('id')
        .single()
      if (error) throw error
      if (!created) throw new Error('Ο αθλητής δεν αποθηκεύτηκε. Δοκίμασε ξανά.')
      setNotice('Ο αθλητής δημιουργήθηκε.')
      setNewAthleteOpen(false)
      setSelectedId(created.id)
      await loadAthletes()
    } catch (error) {
      setAthleteError(error instanceof Error ? error.message : 'Παρουσιάστηκε σφάλμα κατά την αποθήκευση.')
    } finally {
      setSavingAthlete(false)
    }
  }

  async function saveRaceTactic(athleteId: string, tactic: { total_m: number; step_m: number; strategy: string; goal_time: string; target_time: string; vdot: number; splits: any[] }) {
    if (!supabase) return
    const { error } = await supabase.from('race_tactics').insert({
      athlete_id: athleteId,
      ...tactic,
      published_at: new Date().toISOString(),
    })
    if (error) setNotice(`Δεν αποθηκεύτηκε η τακτική: ${error.message}`)
    else setNotice('Η τακτική αγώνα δημοσιεύτηκε.')
  }

  async function savePlan() {
    if (!supabase || !selected) return
    const start = new Date().toISOString().slice(0, 10)
    const end = new Date(Date.now() + 27 * 86400000).toISOString().slice(0, 10)
    const weeks = draftWeeks.length ? draftWeeks : Array.from({ length: 4 }, (_, week) => ({
      week: week + 1,
      sessions: [
        { type: 'Easy Run', warmup: '10 λεπτά', main: '40 λεπτά', cooldown: '5 λεπτά' },
        { type: 'Διαλειμματική', warmup: '15 λεπτά', main: '6×400 μ', cooldown: '10 λεπτά' },
        { type: 'Tempo Run', warmup: '15 λεπτά', main: '20 λεπτά', cooldown: '10 λεπτά' },
      ],
    }))
    const { error } = await supabase.from('plans').insert({
      athlete_id: selected.id,
      start_date: start,
      end_date: end,
      paid: false,
      observations: '',
      vdot: 52,
      weeks,
    })
    if (error) setNotice(error.message)
    else {
      setNotice('Το νέο πρόγραμμα δημοσιεύτηκε.')
      await loadPlans(selected.id)
    }
  }

  async function togglePaid() {
    if (!supabase || !currentPlan) return
    await supabase.from('plans').update({ paid: !currentPlan.paid }).eq('id', currentPlan.id)
    await loadPlans(selectedId)
  }

  async function deleteAthlete() {
    if (!supabase || !selected) return
    if (!window.confirm(`Να διαγραφεί ο/η ${selected.name}; Θα διαγραφούν και τα δεδομένα του.`)) return
    const { error } = await supabase.from('athletes').delete().eq('id', selected.id)
    if (error) setNotice(`Δεν έγινε η διαγραφή: ${error.message}`)
    else {
      setSelectedId('')
      setRaceResults([])
      setPlans([])
      await loadAthletes()
      setNotice('Ο αθλητής διαγράφηκε.')
    }
  }

  function formatPace(totalSeconds: number) {
    const seconds = Math.max(0, Math.round(totalSeconds))
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  }

  const intervalRows = useMemo(() => {
    const base = 100
    const result = []
    for (let m = base; m <= 3000; m += m >= 1000 ? 250 : 50) {
      if (m === 1250) continue
      result.push({ m, pace: formatPace(150 - (m / 3000) * 12 - intervalAdjust * 0.6) })
    }
    return result
  }, [intervalAdjust])

  function downloadPdf(title: string, lines: string[]) {
    const pdf = new jsPDF()
    pdf.setFont('helvetica')
    pdf.text(title, 20, 20)
    lines.forEach((line, i) => pdf.text(line, 20, 32 + i * 7))
    pdf.save(`${title}.pdf`)
  }

  if (!supabaseReady) {
    return (
      <main className="setup-page">
        <Logo />
        <div className="setup-card">
          <span className="eyebrow">Απαιτείται σύνδεση</span>
          <h1>Το Runatomy είναι έτοιμο για παραγωγική σύνδεση.</h1>
          <p>Η online βάση δεν έχει ακόμη ενεργοποιηθεί. Δώσε τα δύο δημόσια Supabase credentials μέσω των μεταβλητών περιβάλλοντος.</p>
          <code>VITE_SUPABASE_URL</code>
          <code>VITE_SUPABASE_ANON_KEY</code>
          <p className="muted">Δεν εμφανίζονται δεδομένα demo και κανένα δεδομένο δεν αποθηκεύεται στο localStorage ως πηγή αλήθειας.</p>
        </div>
      </main>
    )
  }

  if (screen === 'home') {
    return (
      <main className="home-page">
        <header className="home-brand">
          <Logo />
          <button className="theme-button" onClick={() => setDark((v) => !v)} aria-label="Αλλαγή θέματος">{dark ? '☀' : '◐'}</button>
        </header>
        <section className="hero-home">
          <span className="eyebrow">Zisis Petsopoulos Coaching</span>
          <h1>Το πρόγραμμα σου,<br /><em>στη σωστή απόσταση.</em></h1>
          <p>Επιστημονικός προγραμματισμός δρόμου μεγάλων αποστάσεων.</p>
        </section>
        <section className="portal-grid">
          <CoachCard
            session={coachSession}
            notice={notice}
            onLogin={coachLogin}
            onEnter={() => setScreen('coach')}
          />
          <article className="portal-card athlete-card">
            <div className="portal-icon">R</div>
            <div>
              <span className="eyebrow">Για αθλητές</span>
              <h2>Athlete’s Portal</h2>
            </div>
            <label>
              Προσωπικός κωδικός ΜΑΑ
              <input value={maaInput} onChange={(e) => setMaaInput(e.target.value)} placeholder="MAA-ZP-XXXXXXXXXX" />
            </label>
            {notice && <p className="error">{notice}</p>}
            <button className="primary" onClick={athleteLogin}>Είσοδος</button>
          </article>
        </section>
      </main>
    )
  }

  if (screen === 'athlete') {
    return (
      <main className="athlete-page">
        <header className="topbar">
          <Logo />
          <button className="theme-button" onClick={() => setDark((v) => !v)}>{dark ? '☀' : '◐'}</button>
        </header>
        {athleteData ? <AthleteView data={athleteData} onPdf={downloadPdf} /> : null}
      </main>
    )
  }

  return (
    <main className="coach-page">
      <header className="topbar">
        <Logo />
        <span className="coach-badge">Zisis Petsopoulos Coaching</span>
        <select value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
          <option value="">Επιλογή αθλητή</option>
          {athletes.map((a) => (
            <option key={a.id} value={a.id}>{a.name} [{a.maa}] · Πλάνο {plans.length ? '✓' : '!'}</option>
          ))}
        </select>
        <button className="outline" onClick={() => { setAthleteError(''); setNewAthleteOpen(true) }}>+ Νέος Αθλητής</button>
        {currentPlan && (
          <button className={`paid-pill ${currentPlan.paid ? 'paid' : 'due'}`} onClick={togglePaid}>
            {currentPlan.paid ? '✓ Πληρωμένο' : '! Εκκρεμεί'}
          </button>
        )}
        <button className="theme-button" onClick={() => setDark((v) => !v)}>{dark ? '☀' : '◐'}</button>
        <button className="logout" onClick={async () => { await supabase?.auth.signOut(); setScreen('home') }}>Αποσύνδεση</button>
      </header>

      <nav className="tabs">
        {tabs.map((tab, i) => (
          <button key={tab} className={activeTab === i ? 'active' : ''} onClick={() => setActiveTab(i)}>
            {tab}
          </button>
        ))}
      </nav>

      {notice && <div className="notice">{notice}</div>}

      {activeTab === 0 && (
        <section className="content-grid">
          {!selected ? (
            <div className="panel action-empty" style={{ gridColumn: '1 / -1' }}>
              <EmptyState title="Δεν έχει επιλεγεί αθλητής" text="Επίλεξε αθλητή από τη λίστα ή πρόσθεσε τον πρώτο αθλητή για να ξεκινήσεις." />
              <button className="primary" onClick={() => { setAthleteError(''); setNewAthleteOpen(true) }}>+ Προσθήκη αθλητή</button>
            </div>
          ) : (
            <>
              <aside className="panel athlete-summary">
                <span className="eyebrow">Ενεργός αθλητής</span>
                <h2>{selected.name}</h2>
                <p className="maa">{selected.maa}</p>
                <div className="summary-grid">
                  <Metric label="Ηλικία" value={selected.age || '—'} />
                  <Metric label="Βάρος" value={selected.weight_kg ? `${selected.weight_kg} kg` : '—'} />
                  <Metric label="Ύψος" value={selected.height_cm ? `${selected.height_cm} cm` : '—'} />
                </div>
                <button className="outline" onClick={() => setEditMaaOpen(true)}>Αλλαγή ΜΑΑ</button>
                <button className="outline danger-button" onClick={deleteAthlete}>Διαγραφή αθλητή</button>
              </aside>
              <div className="panel plan-builder">
                <div className="panel-head">
                  <div><span className="eyebrow">Κύκλος 4 εβδομάδων</span><h2>Συντάκτης προγράμματος</h2></div>
                  <button className="primary" onClick={savePlan}>Δημοσίευση νέου</button>
                </div>
                <div className="draft-editor">
                  {draftWeeks.length ? draftWeeks.map((week: any, weekIndex: number) => (
                    <article key={week.week || weekIndex}>
                      <h3>Εβδομάδα {weekIndex + 1}</h3>
                      {(week.sessions || []).map((session: any, sessionIndex: number) => (
                        <div className="session" key={sessionIndex}>
                          <select
                            value={session.type}
                            onChange={(e) => setDraftWeeks((all) => all.map((w, wi) => wi === weekIndex ? {
                              ...w,
                              sessions: w.sessions.map((s: any, si: number) => si === sessionIndex ? { ...s, type: e.target.value } : s),
                            } : w))}
                          >
                            <option>Easy Run</option>
                            <option>Long Run</option>
                            <option>Tempo Run</option>
                            <option>Διαλειμματική</option>
                          </select>
                          {(['warmup', 'main', 'cooldown'] as const).map((field) => (
                            <input
                              key={field}
                              value={session[field]}
                              aria-label={field === 'warmup' ? 'Προθέρμανση' : field === 'main' ? 'Κύριο μέρος' : 'Κατεβασμα'}
                              onChange={(e) => setDraftWeeks((all) => all.map((w, wi) => wi === weekIndex ? {
                                ...w,
                                sessions: w.sessions.map((s: any, si: number) => si === sessionIndex ? { ...s, [field]: e.target.value } : s),
                              } : w))}
                            />
                          ))}
                        </div>
                      ))}
                    </article>
                  )) : <button className="outline" onClick={() => setDraftWeeks(Array.from({ length: 4 }, (_, week) => ({
                    week: week + 1,
                    sessions: [
                      { type: 'Easy Run', warmup: '10 λεπτά', main: '40 λεπτά', cooldown: '5 λεπτά' },
                      { type: 'Διαλειμματική', warmup: '15 λεπτά', main: '6×400 μ', cooldown: '10 λεπτά' },
                      { type: 'Tempo Run', warmup: '15 λεπτά', main: '20 λεπτά', cooldown: '10 λεπτά' },
                    ],
                  })))}>Δημιουργία 4εβδομάδου σχεδίου</button>}
                </div>
                {currentPlan ? (
                  <div className="plan-history">
                    {plans.map((plan, index) => (
                      <details key={plan.id} open={index === 0}>
                        <summary>
                          <strong>{index === 0 ? 'Πιο πρόσφατο · ' : ''}{plan.start_date} — {plan.end_date}</strong>
                          <span>VDOT {plan.vdot}</span>
                        </summary>
                        <div className="weeks">
                          {(plan.weeks || []).map((week: any) => (
                            <article key={week.week}>
                              <h3>Εβδομάδα {week.week}</h3>
                              {(week.sessions || []).map((session: any, i: number) => (
                                <div className="session" key={i}>
                                  <select defaultValue={session.type}>
                                    <option>Easy Run</option>
                                    <option>Long Run</option>
                                    <option>Tempo Run</option>
                                    <option>Διαλειμματική</option>
                                  </select>
                                  <input defaultValue={session.warmup} aria-label="Προθέρμανση" />
                                  <input defaultValue={session.main} aria-label="Κύριο μέρος" />
                                  <input defaultValue={session.cooldown} aria-label="Κατεβασμα" />
                                </div>
                              ))}
                            </article>
                          ))}
                        </div>
                      </details>
                    ))}
                  </div>
                ) : <EmptyState title="Δεν υπάρχει πρόγραμμα" text="Δημοσίευσε τον πρώτο 4εβδομάδο κύκλο." />}
                {selected && (
                  <button className="outline" onClick={() => downloadPdf(`Πρόγραμμα ${selected.name}`, plans.flatMap((p) => [`${p.start_date} - ${p.end_date}`, JSON.stringify(p.weeks)]))}>
                    Κατέβασμα PDF
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {activeTab === 1 && (
        <section className="content-grid">
          <div className="panel">
            <div className="panel-head">
              <div><span className="eyebrow">Αρχείο αθλητών</span><h2>Προσωπικά στοιχεία</h2></div>
              <button className="primary" onClick={() => { setAthleteError(''); setNewAthleteOpen(true) }}>+ Νέος Αθλητής</button>
            </div>
            {!athletes.length ? (
              <div className="action-empty">
                <EmptyState title="Δεν υπάρχουν αθλητές" text="Πρόσθεσε τον πρώτο αθλητή για να ξεκινήσεις." />
                <button className="primary" onClick={() => { setAthleteError(''); setNewAthleteOpen(true) }}>+ Δημιουργία πρώτου αθλητή</button>
              </div>
            ) :
              <div className="athlete-table">
                {athletes.map((a) => (
                  <button key={a.id} onClick={() => { setSelectedId(a.id); setActiveTab(0) }}>
                    <strong>{a.name}</strong><span>{a.maa}</span><span>{a.email || 'Χωρίς email'}</span>
                  </button>
                ))}
              </div>}
            {selected && (
              <div className="athlete-details">
                <div className="panel-head">
                  <div><span className="eyebrow">Στοιχεία & ιστορικό</span><h2>{selected.name}</h2></div>
                  <button className="outline" onClick={() => exportBackup(selected, plans, raceResults)}>Εξαγωγή δεδομένων</button>
                </div>
                <RaceResultManager
                  athleteId={selected.id}
                  results={raceResults}
                  onSaved={() => loadRaceResults(selected.id)}
                />
              </div>
            )}
          </div>
        </section>
      )}

      {activeTab === 2 && (
        <section className="content-grid">
          <div className="panel">
            <div className="panel-head"><div><span className="eyebrow">Race strategy</span><h2>Τακτική αγώνα</h2></div></div>
            {!selected ? <EmptyState title="Επίλεξε αθλητή" text="Η τακτική αγώνα δημοσιεύεται στο προσωπικό του πρόγραμμα." /> :
              <RaceTactic
                selected={selected}
                onSave={async (tactic) => saveRaceTactic(selected.id, tactic)}
                onPdf={(lines) => downloadPdf(`Τακτική αγώνα ${selected.name}`, lines)}
              />}
          </div>
        </section>
      )}

      {activeTab === 3 && (
        <section className="content-grid">
          <aside className="panel">
            <span className="eyebrow">Αύξηση έντασης</span>
            <h2>Διαλιματικές προπονήσεις</h2>
            <label>Προσαρμογή έντασης
              <input type="range" min="-10" max="10" value={intervalAdjust} onChange={(e) => setIntervalAdjust(Number(e.target.value))} />
            </label>
            <strong>{intervalAdjust > 0 ? '+' : ''}{intervalAdjust}%</strong>
            <div className="interval-table">
              {intervalRows.map((row) => <div key={row.m}><span>{row.m.toLocaleString('el-GR')} μ</span><strong>{row.pace} /km</strong></div>)}
            </div>
          </aside>
          <div className="panel">
            <span className="eyebrow">Πρόβλεψη</span><h2>Ζώνες καρδιακών παλμών</h2>
            <HeartZones />
          </div>
          <div className="panel">
            <span className="eyebrow">Εκτίμηση αγώνα</span><h2>Πρόβλεψη χρόνων</h2>
            <RacePrediction />
          </div>
        </section>
      )}

      {newAthleteOpen && (
        <Modal title="Νέος Αθλητής" onClose={() => setNewAthleteOpen(false)}>
          <form onSubmit={(e) => { e.preventDefault(); void createAthlete(new FormData(e.currentTarget)) }}>
            <label>Ονοματεπώνυμο<input name="name" required /></label>
            <label>Email<input name="email" type="email" /></label>
            <div className="form-row">
              <label>Ηλικία<input name="age" type="number" /></label>
              <label>Ύψος (cm)<input name="height" type="number" /></label>
              <label>Βάρος (kg)<input name="weight" type="number" /></label>
            </div>
            <div className="form-row">
              <label>5 km – χρόνος (δευτ.)<input name="pb5" type="number" min="1" /></label>
              <label>10 km – χρόνος (δευτ.)<input name="pb10" type="number" min="1" /></label>
              <label>Ημιμαραθώνιος – δευτ.<input name="pbhm" type="number" min="1" /></label>
            </div>
            <div className="form-row">
              <label>Μαραθώνιος – δευτ.<input name="pbm" type="number" min="1" /></label>
              <label>Ρυθμός LT2/Tempo (λ:δδ/κμ)<input name="tempo" placeholder="4:20" /></label>
            </div>
            <label>Στόχοι<textarea name="goals" /></label>
            <label>Ιδιωτικές σημειώσεις προπονητή<textarea name="privateNotes" /></label>
            {athleteError && <p className="error modal-error" role="alert">{athleteError}</p>}
            <button className="primary" type="submit" disabled={savingAthlete}>
              {savingAthlete ? 'Αποθήκευση…' : 'Δημιουργία & προσωπικός ΜΑΑ'}
            </button>
          </form>
        </Modal>
      )}
      {editMaaOpen && selected && (
        <EditMaaModal athlete={selected} onClose={() => setEditMaaOpen(false)} onSaved={async () => { await loadAthletes(); setEditMaaOpen(false) }} />
      )}
    </main>
  )
}

function Logo() {
  return <div className="logo"><span className="logo-mark">R</span><strong>Runatomy</strong></div>
}

function CoachCard({ session, notice, onLogin, onEnter }: { session: boolean; notice: string; onLogin: (e: string, p: string) => void; onEnter: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  return (
    <article className="portal-card coach-card">
      <div className="portal-icon">Z</div>
      <div><span className="eyebrow">Για τον προπονητή</span><h2>Coach’s Portal</h2></div>
      {session ? (
        <button className="primary" onClick={onEnter}>Συνέχεια</button>
      ) : (
        <>
          <label>Email<input value={email} onChange={(e) => setEmail(e.target.value)} type="email" /></label>
          <label>Κωδικός<input value={password} onChange={(e) => setPassword(e.target.value)} type="password" /></label>
          {notice && <p className="error">{notice}</p>}
          <button className="primary" onClick={() => onLogin(email, password)}>Σύνδεση</button>
        </>
      )}
    </article>
  )
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="empty-state"><div className="empty-ring">R</div><h3>{title}</h3><p>{text}</p></div>
}

function Metric({ label, value }: { label: string; value: string | number }) {
  return <div className="metric"><span>{label}</span><strong>{value}</strong></div>
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}><div className="modal"><div className="modal-head"><h2>{title}</h2><button onClick={onClose}>×</button></div>{children}</div></div>
}

function EditMaaModal({ athlete, onClose, onSaved }: { athlete: Athlete; onClose: () => void; onSaved: () => void }) {
  const [maa, setMaa] = useState(athlete.maa)
  async function save() {
    if (!/^MAA-ZP-[A-Z0-9]{10}$/.test(maa)) return
    await supabase?.from('athletes').update({ maa }).eq('id', athlete.id)
    onSaved()
  }
  return <Modal title="Αλλαγή προσωπικού ΜΑΑ" onClose={onClose}><label>Νέος κωδικός<input value={maa} onChange={(e) => setMaa(e.target.value.toUpperCase())} /><small>Μορφή MAA-ZP-XXXXXXXXXX</small></label><button className="primary" onClick={save}>Αποθήκευση</button></Modal>
}

function RaceResultManager({
  athleteId,
  results,
  onSaved,
}: {
  athleteId: string
  results: RaceResult[]
  onSaved: () => void
}) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [event, setEvent] = useState('')
  const [distance, setDistance] = useState(5000)
  const [timeSeconds, setTimeSeconds] = useState(1500)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')

  async function saveResult() {
    setError('')
    if (!supabase) return
    if (!event.trim()) {
      setError('Συμπλήρωσε τον τίτλο του αγώνα.')
      return
    }
    const { error: saveError } = await supabase.from('race_results').insert({
      athlete_id: athleteId,
      date,
      event: event.trim(),
      distance_km: distance / 1000,
      time: timeSeconds,
      notes: notes.trim() || null,
    })
    if (saveError) {
      setError(saveError.message)
      return
    }
    setEvent('')
    setNotes('')
    onSaved()
  }

  async function deleteResult(id: string) {
    if (!supabase) return
    const { error: deleteError } = await supabase.from('race_results').delete().eq('id', id)
    if (deleteError) setError(deleteError.message)
    else onSaved()
  }

  return (
    <div className="race-manager">
      <h3>Αγώνες & μελλοντικές συμμετοχές</h3>
      <div className="form-row">
        <label>Ημερομηνία<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>Αγώνισμα<input value={event} onChange={(e) => setEvent(e.target.value)} placeholder="5 km / Μαραθώνιος" /></label>
        <label>Απόσταση (μ)<input type="number" min="100" value={distance} onChange={(e) => setDistance(Number(e.target.value))} /></label>
      </div>
      <div className="form-row">
        <label>Χρόνος (δευτερόλεπτα)<input type="number" min="1" value={timeSeconds} onChange={(e) => setTimeSeconds(Number(e.target.value))} /></label>
        <label>Σημειώσεις<input value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
        <button className="primary" onClick={saveResult}>Αποθήκευση αγώνα</button>
      </div>
      {error && <p className="error modal-error" role="alert">{error}</p>}
      <div className="race-list">
        {results.length ? results.map((result) => (
          <div key={result.id}>
            <strong>{result.date}</strong>
            <span>{result.event} · {(result.distance_km * 1000).toLocaleString('el-GR')} μ</span>
            <span>{formatDuration(result.time)}</span>
            <button className="outline" onClick={() => deleteResult(result.id)}>Διαγραφή</button>
          </div>
        )) : <p className="muted">Δεν υπάρχει ακόμη ιστορικό αγώνων.</p>}
      </div>
    </div>
  )
}

function formatDuration(seconds: number) {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

function exportBackup(athlete: Athlete, plans: Plan[], raceResults: RaceResult[]) {
  const blob = new Blob([JSON.stringify({ athlete, plans, raceResults, exportedAt: new Date().toISOString() }, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `runatomy-${athlete.name.replace(/[^a-zA-Z0-9Α-Ωα-ω]/g, '-')}-backup.json`
  link.click()
  URL.revokeObjectURL(url)
}

function AthleteView({ data, onPdf }: { data: any; onPdf: (title: string, lines: string[]) => void }) {
  return (
    <section className="athlete-view">
      <header><span className="eyebrow">Personal plan</span><h1>Καλησπέρα, {data.name}</h1><p>Zisis Petsopoulos Coaching</p></header>
      {(data.plans || []).length ? (data.plans as Plan[]).map((plan, i) => (
        <article className="panel plan-history" key={plan.id}>
          <div className="panel-head"><div><span className="eyebrow">{i === 0 ? 'Τελευταίο πρόγραμμα' : 'Ιστορικό'}</span><h2>{plan.start_date} — {plan.end_date}</h2></div><strong>VDOT {plan.vdot}</strong></div>
          {plan.observations && <p>{plan.observations}</p>}
          <div className="weeks">{(plan.weeks || []).map((week: any) => <article key={week.week}><h3>Εβδομάδα {week.week}</h3>{week.sessions.map((s: any, j: number) => <div className="session athlete-session" key={j}><strong>{s.type}</strong><span>{s.warmup}</span><span>{s.main}</span><span>{s.cooldown}</span></div>)}</article>)}</div>
          <button className="outline" onClick={() => onPdf(`Πρόγραμμα ${data.name}`, [`${plan.start_date} - ${plan.end_date}`, JSON.stringify(plan.weeks)])}>Κατέβασμα PDF</button>
        </article>
      )) : <EmptyState title="Δεν υπάρχει ακόμη πρόγραμμα" text="Ο προπονητής θα δημοσιεύσει σύντομα τον πρώτο κύκλο." />}
    </section>
  )
}

function RaceTactic({
  selected,
  onSave,
  onPdf,
}: {
  selected: Athlete
  onSave: (tactic: { total_m: number; step_m: number; strategy: string; goal_time: string; target_time: string; vdot: number; splits: any[] }) => void
  onPdf: (lines: string[]) => void
}) {
  const [distance, setDistance] = useState(42195)
  const [goal, setGoal] = useState('3:30:00')
  const [strategy, setStrategy] = useState('Σταθερός ρυθμός με σταθερή ενέργεια')
  const splits = useMemo(() => {
    const seconds = goal.split(':').reduce((sum, n) => sum * 60 + Number(n), 0)
    const pace = seconds / (distance / 1000)
    return Array.from({ length: Math.ceil(distance / 1000) }, (_, i) => ({ from: i * 1000, to: Math.min((i + 1) * 1000, distance), pace }))
  }, [distance, goal])
  const formattedSplits = splits.map((s) => ({
    from_m: s.from,
    to_m: s.to,
    pace_sec: Math.round(s.pace),
  }))
  return (
    <div>
      <div className="form-row">
        <label>Απόσταση (μ)<input type="number" value={distance} onChange={(e) => setDistance(Number(e.target.value))} /></label>
        <label>Στόχος (Ω:Λ:Δ)<input value={goal} onChange={(e) => setGoal(e.target.value)} /></label>
      </div>
      <label>Στρατηγική<textarea value={strategy} onChange={(e) => setStrategy(e.target.value)} /></label>
      <div className="split-table"><div><strong>Χιλιόμετρο</strong><strong>Ρυθμός</strong></div>{splits.slice(0, 42).map((s, i) => <div key={i}><span>{i + 1} km</span><span>{formatRacePace(s.pace)}</span></div>)}</div>
      <div className="button-row">
        <button className="primary" onClick={() => onSave({
          total_m: distance,
          step_m: 1000,
          strategy,
          goal_time: goal,
          target_time: goal,
          vdot: 52,
          splits: formattedSplits,
        })}>Δημοσίευση τακτικής</button>
        <button className="outline" onClick={() => onPdf([`Αθλητής: ${selected.name}`, `Απόσταση: ${distance} m`, `Στόχος: ${goal}`, `Στρατηγική: ${strategy}`, ...splits.map((s, i) => `${i + 1} km · ${formatRacePace(s.pace)} /km`)])}>Κατέβασμα PDF</button>
      </div>
    </div>
  )
}

function formatRacePace(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`
}

function HeartZones() {
  const maxHr = 190
  const zones = [
    ['Z1 Ανάκαμψη', 50, 60], ['Z2 Easy', 60, 70], ['Z3 Tempo', 70, 80], ['Z4 Διάλειμμα', 80, 90], ['Z5 Μέγιστη', 90, 100],
  ]
  return <div className="zone-table">{zones.map(([name, low, high]) => <div key={String(name)}><span>{name}</span><strong>{Math.round(maxHr * Number(low) / 100)}–{Math.round(maxHr * Number(high) / 100)} bpm</strong></div>)}</div>
}

function RacePrediction() {
  const [vdot, setVdot] = useState(52)
  const table = [
    ['5 km', 30], ['10 km', 52], ['Ημιμαραθώνιος', 109], ['Μαραθώνιος', 230],
  ]
  return <><label>VDOT<input type="number" value={vdot} onChange={(e) => setVdot(Number(e.target.value))} /></label><div className="zone-table">{table.map(([name, factor]) => <div key={String(name)}><span>{name}</span><strong>{formatRacePace((Number(factor) * 60) / (vdot / 50))}</strong></div>)}</div></>
}

export default App
