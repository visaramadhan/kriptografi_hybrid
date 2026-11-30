"use client"

import { useEffect, useMemo, useState } from "react"
import { encryptCaesar } from "@/lib/caesar.js"
import { encryptAffine } from "@/lib/affine.js"
import { encryptHybrid } from "@/lib/hybrid.js"

const invertibleAValues = [1, 3, 5, 7, 9, 11, 15, 17, 19, 21, 23, 25]

// Tambahkan hasil hitung frekuensi ke dalam map yang sudah ada (untuk agregasi
// lintas ribuan record tanpa menyortir berulang kali).
function accumulateFrequency(map, cipher) {
  for (const ch of cipher) {
    map.set(ch, (map.get(ch) || 0) + 1)
  }
  return map
}

// Ubah map frekuensi menjadi daftar [karakter, jumlah] terurut.
function frequencyEntries(map) {
  return Array.from(map.entries()).sort(([a], [b]) => (a < b ? -1 : 1))
}

// Gabungkan seluruh kolom satu baris dataset menjadi satu baris plaintext.
function recordToPlaintext(record) {
  return Object.values(record)
    .map((value) => (value == null ? "" : String(value)))
    .join("|")
}

export default function AnalysisPage() {
  const [text, setText] = useState("KRIPTOGRAFIHYBRID")
  const [a, setA] = useState(invertibleAValues[1])
  const [b, setB] = useState(8)
  const [k1, setK1] = useState(3)
  const [k2, setK2] = useState(7)
  const [runs, setRuns] = useState(5)
  const [keyMode, setKeyMode] = useState("manual")
  const [results, setResults] = useState(null)
  const [sessionId, setSessionId] = useState(null)
  const [sessionNumber, setSessionNumber] = useState(null)
  const [sessionTestType, setSessionTestType] = useState("analysis")
  const [sessionAlgorithm, setSessionAlgorithm] = useState("multi")
  const [sessionGroup, setSessionGroup] = useState("")
  const [sessionGroupNo, setSessionGroupNo] = useState("")
  const [availableSessions, setAvailableSessions] = useState([])
  const [selectedExistingSessionId, setSelectedExistingSessionId] = useState("")

  const [dataSource, setDataSource] = useState("dataset")
  const [dataset, setDataset] = useState(null)
  const [datasetStatus, setDatasetStatus] = useState("Memuat dataset mahasiswa…")
  const [progress, setProgress] = useState(null)
  const [running, setRunning] = useState(false)

  // Satu plaintext per baris dataset; seluruh kolom digabung.
  const datasetPlaintexts = useMemo(() => {
    if (!dataset?.records?.length) return []
    return dataset.records.map(recordToPlaintext)
  }, [dataset])

  const effectiveText = useMemo(() => {
    if (dataSource === "dataset") return datasetPlaintexts.join("\n")
    return text
  }, [dataSource, datasetPlaintexts, text])

  const inputStats = useMemo(() => {
    const normalized = effectiveText.toUpperCase().replace(/[^A-Z]/g, "")
    const length = normalized.length
    const uniqueChars = normalized ? new Set(normalized.split("")).size : 0
    return { length, uniqueChars }
  }, [effectiveText])

  const inputSizeKb = useMemo(() => {
    if (typeof window === "undefined") return 0
    const bytes = new TextEncoder().encode(effectiveText || "").length
    return bytes / 1024
  }, [effectiveText])

  const summary = useMemo(() => {
    if (!results) return null
    const baseline = results.caesar.avgTime
    const items = [
      {
        key: "caesar",
        label: "Caesar",
        avgTime: results.caesar.avgTime,
        minTime: results.caesar.minTime,
        maxTime: results.caesar.maxTime,
      },
      {
        key: "doubleCaesar",
        label: "Double Caesar",
        avgTime: results.doubleCaesar.avgTime,
        minTime: results.doubleCaesar.minTime,
        maxTime: results.doubleCaesar.maxTime,
      },
      {
        key: "affine",
        label: "Affine",
        avgTime: results.affine.avgTime,
        minTime: results.affine.minTime,
        maxTime: results.affine.maxTime,
      },
      {
        key: "hybrid",
        label: "Hybrid",
        avgTime: results.hybrid.avgTime,
        minTime: results.hybrid.minTime,
        maxTime: results.hybrid.maxTime,
      },
    ]

    return items.map((item) => ({
      ...item,
      relToCaesar:
        baseline && item.avgTime != null && baseline > 0
          ? item.avgTime / baseline
          : null,
    }))
  }, [results])

  const runAnalysis = async () => {
    let aUsed = a
    let bUsed = b
    let k1Used = k1
    let k2Used = k2

    if (keyMode === "random") {
      aUsed =
        invertibleAValues[Math.floor(Math.random() * invertibleAValues.length)]
      bUsed = Math.floor(Math.random() * 26)
      k1Used = Math.floor(Math.random() * 26)
      k2Used = Math.floor(Math.random() * 26)
    } else if (keyMode === "timestamp") {
      const now = Date.now()
      aUsed = invertibleAValues[now % invertibleAValues.length]
      bUsed = now % 26
      k1Used = (now >> 3) % 26
      k2Used = (now >> 5) % 26
    }

    // Sumber plaintext: seluruh baris dataset (satu baris = satu plaintext,
    // semua kolom digabung) atau satu teks manual.
    const plaintexts = dataSource === "dataset" ? datasetPlaintexts : [text]
    if (plaintexts.length === 0) return

    const executions = {
      caesar: { times: [], freqMap: new Map() },
      doubleCaesar: { times: [], freqMap: new Map() },
      affine: { times: [], freqMap: new Map() },
      hybrid: { times: [], freqMap: new Map() },
      hybridVariants: {
        c_a: { times: [] },
        dc_a: { times: [] },
        c_dc_a: { times: [] },
      },
    }
    let caesarCipher = ""
    let doubleCaesarCipher = ""
    let affineCipher = ""
    let hybridCipher = ""

    const iterations = Math.max(1, Math.min(Number(runs) || 1, 50))
    const totalSteps = iterations * plaintexts.length
    let processed = 0

    setRunning(true)
    setProgress({ done: 0, total: totalSteps })
    // Beri kesempatan UI menggambar progress sebelum loop berat dimulai.
    await new Promise((resolve) => setTimeout(resolve, 0))

    try {
      for (let i = 0; i < iterations; i++) {
        for (let j = 0; j < plaintexts.length; j++) {
          const plaintext = plaintexts[j]

          let start = performance.now()
          const caesar = encryptCaesar(plaintext, k1Used)
          let end = performance.now()
          executions.caesar.times.push(end - start)
          accumulateFrequency(executions.caesar.freqMap, caesar)
          caesarCipher = caesar

          start = performance.now()
          const doubleCaesar = encryptCaesar(
            encryptCaesar(plaintext, k1Used),
            k2Used
          )
          end = performance.now()
          executions.doubleCaesar.times.push(end - start)
          accumulateFrequency(executions.doubleCaesar.freqMap, doubleCaesar)
          doubleCaesarCipher = doubleCaesar

          start = performance.now()
          const affine = encryptAffine(plaintext, aUsed, bUsed)
          end = performance.now()
          executions.affine.times.push(end - start)
          accumulateFrequency(executions.affine.freqMap, affine)
          affineCipher = affine

          start = performance.now()
          const hybrid = encryptHybrid(plaintext, aUsed, bUsed, k1Used, k2Used)
          end = performance.now()
          executions.hybrid.times.push(end - start)
          accumulateFrequency(executions.hybrid.freqMap, hybrid)
          hybridCipher = hybrid

          start = performance.now()
          const c_a = encryptAffine(encryptCaesar(plaintext, k1Used), aUsed, bUsed)
          end = performance.now()
          executions.hybridVariants.c_a.times.push(end - start)

          start = performance.now()
          const dc_a = encryptAffine(
            encryptCaesar(encryptCaesar(plaintext, k1Used), k2Used),
            aUsed,
            bUsed
          )
          end = performance.now()
          executions.hybridVariants.dc_a.times.push(end - start)

          start = performance.now()
          const c_dc_a = encryptAffine(
            encryptCaesar(encryptCaesar(encryptCaesar(plaintext, k1Used), k2Used), k2Used),
            aUsed,
            bUsed
          )
          end = performance.now()
          executions.hybridVariants.c_dc_a.times.push(end - start)

          processed += 1
          // Lepaskan event loop tiap 200 baris agar halaman tetap responsif.
          if (plaintexts.length > 200 && processed % 200 === 0) {
            setProgress({ done: processed, total: totalSteps })
            await new Promise((resolve) => setTimeout(resolve, 0))
          }
        }
      }
    } finally {
      setProgress(null)
      setRunning(false)
    }

    function aggregateTimes(times) {
      if (!times.length) {
        return { avgTime: 0, minTime: 0, maxTime: 0 }
      }
      let sum = 0
      let minTime = Infinity
      let maxTime = -Infinity
      for (const t of times) {
        sum += t
        if (t < minTime) minTime = t
        if (t > maxTime) maxTime = t
      }
      return { avgTime: sum / times.length, minTime, maxTime }
    }

    const aggregated = {
      caesar: {
        ...aggregateTimes(executions.caesar.times),
        cipher: caesarCipher,
        freq: frequencyEntries(executions.caesar.freqMap),
      },
      doubleCaesar: {
        ...aggregateTimes(executions.doubleCaesar.times),
        cipher: doubleCaesarCipher,
        freq: frequencyEntries(executions.doubleCaesar.freqMap),
      },
      affine: {
        ...aggregateTimes(executions.affine.times),
        cipher: affineCipher,
        freq: frequencyEntries(executions.affine.freqMap),
      },
      hybrid: {
        ...aggregateTimes(executions.hybrid.times),
        cipher: hybridCipher,
        freq: frequencyEntries(executions.hybrid.freqMap),
      },
      hybridVariants: {
        c_a: { ...aggregateTimes(executions.hybridVariants.c_a.times) },
        dc_a: { ...aggregateTimes(executions.hybridVariants.dc_a.times) },
        c_dc_a: { ...aggregateTimes(executions.hybridVariants.c_dc_a.times) },
      },
    }

    setResults(aggregated)

    try {
      const fromDataset = dataSource === "dataset"
      const normalizedLength = fromDataset
        ? inputStats.length
        : text
        ? text.toUpperCase().replace(/[^A-Z]/g, "").length
        : 0

      // Privasi: pada mode dataset, jangan kirim plaintext mentah maupun contoh
      // ciphertext (dapat dibalik) ke server/log. Hanya metrik waktu & frekuensi.
      const metricsForLog = fromDataset
        ? {
            caesar: { ...aggregated.caesar, cipher: "" },
            doubleCaesar: { ...aggregated.doubleCaesar, cipher: "" },
            affine: { ...aggregated.affine, cipher: "" },
            hybrid: { ...aggregated.hybrid, cipher: "" },
            hybridVariants: aggregated.hybridVariants,
          }
        : aggregated

      await fetch("/api/experiment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "analysis",
          text: fromDataset ? "" : text,
          textLength: normalizedLength,
          keyMode,
          keys: { a: aUsed, b: bUsed, k1: k1Used, k2: k2Used },
          source: fromDataset ? "analysis-page-dataset" : "analysis-page",
          metrics: metricsForLog,
          sessionId,
        }),
      })
    } catch (e) {
    }
  }

  useEffect(() => {
    async function loadSessions() {
      try {
        const res = await fetch("/api/sessions")
        if (!res.ok) return
        const data = await res.json()
        setAvailableSessions(data.sessions || [])
      } catch {}
    }
    loadSessions()
  }, [])

  // Muat dataset mahasiswa sekali saat halaman dibuka; bila gagal, kembali ke teks manual.
  useEffect(() => {
    let cancelled = false

    async function loadDataset() {
      try {
        const res = await fetch("/api/analysis-dataset", { cache: "no-store" })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const payload = await res.json()
        if (cancelled) return
        if (!payload?.records?.length) throw new Error("dataset kosong")

        setDataset(payload)
        setDatasetStatus(
          `${payload.total.toLocaleString("id-ID")} record × ${payload.columns.length} kolom dari ${payload.source}`
        )
      } catch (error) {
        if (cancelled) return
        setDataset(null)
        setDataSource("manual")
        setDatasetStatus(
          `Dataset tidak dapat dimuat (${error.message}); memakai teks manual.`
        )
      }
    }

    loadDataset()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (typeof window === "undefined") return
    const idFromUrl = new URLSearchParams(window.location.search).get("sessionId")
    if (!idFromUrl) return
    setSelectedExistingSessionId(idFromUrl)
  }, [])

  useEffect(() => {
    if (!selectedExistingSessionId) return
    const s = availableSessions.find((x) => x.id === selectedExistingSessionId)
    setSessionId(selectedExistingSessionId)
    setSessionNumber(s ? s.number : null)
    try {
      if (typeof window !== "undefined") {
        window.localStorage.setItem("activeSessionId", selectedExistingSessionId)
      }
    } catch {}
    if (s && typeof s.runCount === "number") {
      setRuns(String(s.runCount))
    }
    if (s && typeof s.keyMode === "string" && s.keyMode) {
      setKeyMode(s.keyMode)
    }
    if (s && typeof s.testType === "string" && s.testType) {
      setSessionTestType(s.testType)
    }
    if (s && typeof s.algorithm === "string" && s.algorithm) {
      setSessionAlgorithm(s.algorithm)
    }
    if (s && typeof s.group === "string") {
      setSessionGroup(s.group || "")
    }
    if (s && typeof s.groupNo === "number") {
      setSessionGroupNo(String(s.groupNo))
    }
  }, [selectedExistingSessionId, availableSessions])

  const bestKey = useMemo(() => {
    if (!summary) return null
    return summary.reduce((best, current) => {
      if (!best) return current
      return current.avgTime < best.avgTime ? current : best
    }, null)
  }, [summary])

  return (
    <div className="w-full space-y-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Analisis Algoritma Cipher
        </h1>
        <p className="text-sm text-slate-500">
          Bandingkan waktu eksekusi dan distribusi huruf antara Caesar, Double Caesar,
          Affine, dan Hybrid.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <section className="space-y-4 lg:col-span-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Sesi Pengujian</h2>
              <span className="text-xs text-slate-400">
                {sessionNumber ? `No Sesi: ${sessionNumber}` : "Belum ada sesi"}
              </span>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-3">
              <div className="space-y-1 md:col-span-2">
                <label className="text-[11px] font-medium text-slate-500">Pilih Sesi</label>
                <select
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  value={selectedExistingSessionId}
                  onChange={(e) => setSelectedExistingSessionId(e.target.value)}
                >
                  <option value="">(Buat sesi baru di bawah)</option>
                  {availableSessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {`No ${s.number} • ${s.group || "-"} • ${s.testType || "-"} • ${s.algorithm || "-"}`}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500">Aksi Cepat</label>
                <div className="flex gap-2">
                  <a
                    href="/sessions"
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-center text-xs font-medium text-slate-700 shadow-sm transition hover:border-blue-500 hover:text-blue-700"
                  >
                    Atur Sesi
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedExistingSessionId("")
                      setSessionId(null)
                      setSessionNumber(null)
                    }}
                    className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm transition hover:border-blue-500 hover:text-blue-700"
                  >
                    Lepas
                  </button>
                </div>
              </div>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500">Algoritma</label>
                <select
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  value={sessionAlgorithm}
                  onChange={(e) => setSessionAlgorithm(e.target.value)}
                >
                  <option value="multi">Multi</option>
                  <option value="caesar">Caesar</option>
                  <option value="double-caesar">Double Caesar</option>
                  <option value="affine">Affine</option>
                  <option value="hybrid">Hybrid</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500">Mode Kunci</label>
                <input
                  type="text"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  value={keyMode}
                  onChange={(e) => setKeyMode(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500">Panjang Teks</label>
                <input
                  type="number"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  value={inputStats.length}
                  readOnly
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500">Jumlah Run</label>
                <input
                  type="number"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  value={runs}
                  onChange={(e) => setRuns(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500">Jenis Uji</label>
                <input
                  type="text"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  value={sessionTestType}
                  onChange={(e) => setSessionTestType(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500">Kelompok</label>
                <input
                  type="text"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  placeholder="Kelompok 1"
                  value={sessionGroup}
                  onChange={(e) => setSessionGroup(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500">No Kelompok</label>
                <input
                  type="number"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  value={sessionGroupNo}
                  onChange={(e) => setSessionGroupNo(e.target.value)}
                />
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={async () => {
                  const payload = {
                    algorithm: sessionAlgorithm,
                    keyMode,
                    textLength: inputStats.length,
                    runCount: Number(runs) || 0,
                    testType: sessionTestType || "analysis",
                    group: sessionGroup || undefined,
                    groupNo: sessionGroupNo ? Number(sessionGroupNo) : undefined,
                  }
                  const res = await fetch("/api/sessions", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(payload),
                  })
                  if (res.ok) {
                    const data = await res.json()
                    setSessionId(data.id)
                    setSessionNumber(data.number)
                    setSelectedExistingSessionId(data.id)
                    try {
                      if (typeof window !== "undefined") {
                        window.localStorage.setItem("activeSessionId", data.id)
                      }
                    } catch {}
                    try {
                      const refreshed = await fetch("/api/sessions")
                      if (refreshed.ok) {
                        const newData = await refreshed.json()
                        setAvailableSessions(newData.sessions || [])
                      }
                    } catch {}
                  }
                }}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 shadow-sm transition hover:border-blue-500 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white"
              >
                Buat Sesi
              </button>
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Sumber Data &amp; Pengaturan Analisis</h2>
              <span className="text-xs text-slate-400">
                {dataSource === "dataset"
                  ? `Dataset: ${dataset ? dataset.total.toLocaleString("id-ID") : 0} record`
                  : `Teks saat ini: ${text.length} karakter`}
              </span>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setDataSource("dataset")}
                disabled={!dataset}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  dataSource === "dataset"
                    ? "border-blue-500 bg-blue-50 text-blue-700"
                    : "border-slate-200 bg-white text-slate-600 hover:border-blue-200"
                }`}
              >
                Dataset Mahasiswa
              </button>
              <button
                type="button"
                onClick={() => setDataSource("manual")}
                className={`rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
                  dataSource === "manual"
                    ? "border-blue-500 bg-blue-50 text-blue-700"
                    : "border-slate-200 bg-white text-slate-600 hover:border-blue-200"
                }`}
              >
                Teks Manual
              </button>
            </div>

            {dataSource === "dataset" ? (
              <div className="mt-3 space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs text-slate-600">{datasetStatus}</p>
                {dataset ? (
                  <>
                    <p className="text-[11px] text-slate-500">
                      Seluruh {dataset.total.toLocaleString("id-ID")} baris ×{" "}
                      {dataset.columns.length} kolom dipakai: setiap baris digabung
                      menjadi satu plaintext.
                    </p>
                    <div className="overflow-auto">
                      <table className="min-w-full text-left text-[10px]">
                        <caption className="sr-only">
                          Pratinjau 3 baris pertama dataset mahasiswa
                        </caption>
                        <thead className="text-slate-500">
                          <tr>
                            {dataset.columns.map((column) => (
                              <th
                                key={column}
                                scope="col"
                                className="whitespace-nowrap px-2 py-1 font-medium"
                              >
                                {column}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="text-slate-700">
                          {dataset.records.slice(0, 3).map((record, index) => (
                            <tr key={index} className="border-t border-slate-100">
                              {dataset.columns.map((column) => (
                                <td
                                  key={column}
                                  className="max-w-[220px] truncate whitespace-nowrap px-2 py-1"
                                  title={String(record[column] ?? "")}
                                >
                                  {String(record[column] ?? "—")}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : null}
              </div>
            ) : (
              <textarea
                rows={4}
                className="mt-3 w-full min-h-[120px] rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 shadow-inner outline-none transition focus:border-blue-500 focus:bg-white focus:ring-2 focus:ring-blue-100"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            )}
            <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500">
                  a (Affine)
                </label>
                <input
                  type="number"
                  value={a}
                  onChange={(e) => setA(Number(e.target.value))}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500">
                  b (Affine)
                </label>
                <input
                  type="number"
                  value={b}
                  onChange={(e) => setB(Number(e.target.value))}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500">
                  k1 (Caesar 1)
                </label>
                <input
                  type="number"
                  value={k1}
                  onChange={(e) => setK1(Number(e.target.value))}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500">
                  k2 (Caesar 2)
                </label>
                <input
                  type="number"
                  value={k2}
                  onChange={(e) => setK2(Number(e.target.value))}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500">
                  Jumlah run
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={runs}
                  onChange={(e) => setRuns(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />
              </div>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-500">
                  Mode kunci
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setKeyMode("manual")}
                    className={`flex-1 rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
                      keyMode === "manual"
                        ? "border-blue-500 bg-blue-50 text-blue-700"
                        : "border-slate-200 bg-white text-slate-600 hover:border-blue-200"
                    }`}
                  >
                    Manual
                  </button>
                  <button
                    type="button"
                    onClick={() => setKeyMode("random")}
                    className={`flex-1 rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
                      keyMode === "random"
                        ? "border-blue-500 bg-blue-50 text-blue-700"
                        : "border-slate-200 bg-white text-slate-600 hover:border-blue-200"
                    }`}
                  >
                    Random
                  </button>
                  <button
                    type="button"
                    onClick={() => setKeyMode("timestamp")}
                    className={`flex-1 rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
                      keyMode === "timestamp"
                        ? "border-blue-500 bg-blue-50 text-blue-700"
                        : "border-slate-200 bg-white text-slate-600 hover:border-blue-200"
                    }`}
                  >
                    Timestamp
                  </button>
                </div>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={runAnalysis}
                disabled={running || (dataSource === "dataset" && datasetPlaintexts.length === 0)}
                className="inline-flex h-10 items-center justify-center rounded-xl bg-blue-600 px-4 text-xs font-medium text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white"
              >
                {running ? "Memproses…" : "Jalankan Analisis"}
              </button>
            </div>

            {progress ? (
              <div className="mt-3" aria-live="polite">
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-blue-500 transition-all"
                    style={{
                      width: `${
                        progress.total
                          ? Math.round((progress.done / progress.total) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  Memproses {progress.done.toLocaleString("id-ID")} /{" "}
                  {progress.total.toLocaleString("id-ID")} plaintext…
                </p>
              </div>
            ) : null}

            <p className="mt-2 text-[11px] text-slate-400">
              {dataSource === "dataset"
                ? `Analisis menjalankan enkripsi untuk seluruh ${datasetPlaintexts.length.toLocaleString("id-ID")} baris dataset (semua kolom digabung), diulang sesuai jumlah run, lalu menghitung rata-rata, minimum, dan maksimum.`
                : "Analisis akan menjalankan enkripsi berkali-kali (sesuai jumlah run) untuk mendapatkan rata-rata waktu, minimum, dan maksimum."}
            </p>
          </div>

          {results && summary && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Ringkasan Waktu Eksekusi
                </h2>
                <span className="text-[11px] text-slate-400">
                  Dibandingkan terhadap Caesar sebagai baseline
                </span>
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50">
                      <th className="px-3 py-2 text-left font-semibold uppercase tracking-wide text-slate-500">
                        Algoritma
                      </th>
                      <th className="px-3 py-2 text-right font-semibold uppercase tracking-wide text-slate-500">
                        Ukuran Data (KB)
                      </th>
                      <th className="px-3 py-2 text-right font-semibold uppercase tracking-wide text-slate-500">
                        Rata-rata (ms)
                      </th>
                      <th className="px-3 py-2 text-right font-semibold uppercase tracking-wide text-slate-500">
                        Min (ms)
                      </th>
                      <th className="px-3 py-2 text-right font-semibold uppercase tracking-wide text-slate-500">
                        Max (ms)
                      </th>
                      <th className="px-3 py-2 text-right font-semibold uppercase tracking-wide text-slate-500">
                        x Caesar
                      </th>
                      <th className="px-3 py-2 text-left font-semibold uppercase tracking-wide text-slate-500">
                        Visual
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.map((row) => {
                      const maxAvg = Math.max(
                        summary[0].avgTime,
                        summary[1].avgTime,
                        summary[2].avgTime,
                        summary[3].avgTime
                      )
                      const ratio = maxAvg > 0 ? (row.avgTime / maxAvg) * 100 : 0
                      return (
                        <tr key={row.key} className="border-t border-slate-100">
                          <td className="px-3 py-2 text-slate-700">{row.label}</td>
                          <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-700">
                            {inputSizeKb >= 1 ? inputSizeKb.toFixed(2) : inputSizeKb.toFixed(4)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-800">
                            {row.avgTime.toFixed(3)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-800">
                            {row.minTime.toFixed(3)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-800">
                            {row.maxTime.toFixed(3)}
                          </td>
                          <td className="px-3 py-2 text-right text-[11px] text-slate-700">
                            {row.relToCaesar != null
                              ? `${row.relToCaesar.toFixed(2)}x`
                              : "—"}
                          </td>
                          <td className="px-3 py-2">
                            <div className="h-2 w-full max-w-xs rounded-full bg-slate-100">
                              <div
                                className="h-2 rounded-full bg-blue-500"
                                style={{ width: `${ratio}%` }}
                              />
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {bestKey && (
                <p className="mt-3 text-[11px] text-slate-500">
                  Algoritma tercepat (rata-rata):{" "}
                  <span className="font-semibold text-blue-700">{bestKey.label}</span>{" "}
                  dengan waktu sekitar {bestKey.avgTime.toFixed(3)} ms.
                </p>
              )}
            </div>
          )}

          {results && results.hybridVariants && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Perbandingan Model Hybrid</h2>
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="min-w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-100 bg-slate-50">
                      <th className="px-3 py-2 text-left font-semibold uppercase tracking-wide text-slate-500">
                        Model
                      </th>
                      <th className="px-3 py-2 text-right font-semibold uppercase tracking-wide text-slate-500">
                        Ukuran Data (KB)
                      </th>
                      <th className="px-3 py-2 text-right font-semibold uppercase tracking-wide text-slate-500">
                        Rata-rata (ms)
                      </th>
                      <th className="px-3 py-2 text-right font-semibold uppercase tracking-wide text-slate-500">
                        Min (ms)
                      </th>
                      <th className="px-3 py-2 text-right font-semibold uppercase tracking-wide text-slate-500">
                        Max (ms)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      { key: "c_a", label: "Caesar → Affine" },
                      { key: "dc_a", label: "Double Caesar → Affine" },
                      { key: "c_dc_a", label: "Caesar → Double Caesar → Affine" },
                    ].map((v) => (
                      <tr key={v.key} className="border-t border-slate-100">
                        <td className="px-3 py-2 text-slate-700">{v.label}</td>
                        <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-700">
                          {inputSizeKb >= 1 ? inputSizeKb.toFixed(2) : inputSizeKb.toFixed(4)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-800">
                          {results.hybridVariants[v.key].avgTime.toFixed(3)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-800">
                          {results.hybridVariants[v.key].minTime.toFixed(3)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-800">
                          {results.hybridVariants[v.key].maxTime.toFixed(3)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {results && summary && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900">
                Dimensi Penelitian
              </h2>
              <div className="mt-3 space-y-2 text-[11px] text-slate-600">
                <div>
                  <p className="font-semibold text-slate-800">
                    Implementasi Kriptografi Hybrid
                  </p>
                  <p>
                    Pengujian selalu menyertakan algoritma Hybrid bersama Caesar, Double
                    Caesar, dan Affine. Waktu rata-rata Hybrid saat ini sekitar{" "}
                    <span className="font-mono">
                      {results.hybrid.avgTime.toFixed(3)} ms
                    </span>
                    .
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-slate-800">
                    Manajemen Kunci Dinamis
                  </p>
                  <p>
                    Mode kunci: <span className="font-mono">{keyMode}</span>. Nilai kunci
                    yang digunakan pada pengujian ini adalah{" "}
                    <span className="font-mono">
                      a={a}, b={b}, k1={k1}, k2={k2}
                    </span>
                    , merepresentasikan skema kunci statis atau dinamis.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-slate-800">Keamanan Data</p>
                  <p>
                    Panjang teks uji:{" "}
                    <span className="font-mono">
                      {inputStats.length} huruf, unik {inputStats.uniqueChars}
                    </span>
                    . Distribusi frekuensi ciphertext untuk tiap algoritma ditampilkan di
                    panel kanan sehingga memudahkan analisis ketahanan terhadap serangan
                    berbasis frekuensi.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-slate-800">Waktu Akses Data</p>
                  <p>
                    Tabel ringkasan menunjukkan rata-rata waktu enkripsi per algoritma.
                    Hybrid memiliki waktu sekitar{" "}
                    <span className="font-mono">
                      {results.hybrid.avgTime.toFixed(3)} ms
                    </span>{" "}
                    untuk teks di atas, yang dapat dibandingkan dengan algoritma lain
                    sebagai indikator waktu akses data terenkripsi.
                  </p>
                </div>
                <div>
                  <p className="font-semibold text-slate-800">
                    Efisiensi Pemrosesan Sistem
                  </p>
                  <p>
                    Algoritma tercepat adalah{" "}
                    <span className="font-mono">{bestKey.label}</span> dengan rata-rata{" "}
                    <span className="font-mono">
                      {bestKey.avgTime.toFixed(3)} ms
                    </span>
                    . Perbandingan nilai rata-rata, minimum, dan maksimum di tabel di atas
                    merepresentasikan efisiensi pemrosesan sistem untuk masing-masing
                    algoritma.
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>

        {results && (
          <section className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900">
                Ringkasan Cipher & Pola Huruf
              </h2>
              <div className="mt-3 space-y-3 text-xs text-slate-600">
                <CipherSummary
                  title="Caesar"
                  cipher={results.caesar.cipher}
                  time={results.caesar.avgTime}
                />
                <CipherSummary
                  title="Double Caesar"
                  cipher={results.doubleCaesar.cipher}
                  time={results.doubleCaesar.avgTime}
                />
                <CipherSummary
                  title="Affine"
                  cipher={results.affine.cipher}
                  time={results.affine.avgTime}
                />
                <CipherSummary
                  title="Hybrid"
                  cipher={results.hybrid.cipher}
                  time={results.hybrid.avgTime}
                />
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-sm font-semibold text-slate-900">
                Distribusi Frekuensi Huruf
              </h2>
              <p className="mt-1 text-[11px] text-slate-400">
                Semakin merata distribusi huruf, semakin sulit dilakukan analisis frekuensi
                klasik.
              </p>
              <div className="mt-3 grid gap-4">
                <FrequencyTable
                  title="Caesar"
                  data={results.caesar.freq}
                  colorClass="bg-red-500"
                />
                <FrequencyTable
                  title="Double Caesar"
                  data={results.doubleCaesar.freq}
                  colorClass="bg-orange-500"
                />
                <FrequencyTable
                  title="Affine"
                  data={results.affine.freq}
                  colorClass="bg-emerald-500"
                />
                <FrequencyTable
                  title="Hybrid"
                  data={results.hybrid.freq}
                  colorClass="bg-blue-500"
                />
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}

function CipherSummary({ title, cipher, time }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase text-slate-500">
          {title}
        </span>
        <span className="font-mono text-[11px] text-blue-700">
          {time != null ? `${time.toFixed(3)} ms` : "—"}
        </span>
      </div>
      <p className="mt-1 line-clamp-2 font-mono text-[11px] text-slate-800">
        {cipher || "—"}
      </p>
    </div>
  )
}

function FrequencyTable({ title, data, colorClass }) {
  if (!data || data.length === 0) {
    return (
      <div>
        <h3 className="text-xs font-semibold text-slate-800">{title}</h3>
        <p className="text-[11px] text-slate-400">Tidak ada data frekuensi.</p>
      </div>
    )
  }

  const max = Math.max(...data.map(([, count]) => count))

  return (
    <div>
      <h3 className="text-xs font-semibold text-slate-800">{title}</h3>
      <div className="mt-2 space-y-1">
        {data.map(([ch, count]) => {
          const ratio = max > 0 ? (count / max) * 100 : 0
          return (
            <div
              key={ch}
              className="flex items-center gap-2 text-[11px] text-slate-600"
            >
              <span className="w-4 font-mono text-[11px] text-slate-800">{ch}</span>
              <span className="w-6 text-right font-mono">{count}</span>
              <div className="h-1.5 flex-1 rounded-full bg-slate-100">
                <div
                  className={`h-1.5 rounded-full ${colorClass}`}
                  style={{ width: `${ratio}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
