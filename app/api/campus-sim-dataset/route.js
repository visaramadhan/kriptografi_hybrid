import { readFile } from "node:fs/promises"
import path from "node:path"
import * as XLSX from "xlsx"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Dataset mahasiswa nyata (FST 2000-2026). Identitas (NIM, Nama, Program Studi)
// diambil apa adanya; kolom kehadiran & nilai dibangkitkan secara deterministik
// dari NIM memakai generator berbenih agar hasil konsisten antar pemuatan.
const DATASET_FILE = "Daftar_Mahasiswa_FST_2000-2026.xlsx"
const DATASET_SHEET = "Data Mahasiswa"

function asString(v) {
  return String(v ?? "").trim()
}

async function readDatasetBuffer() {
  const candidates = [
    new URL(`../../../docs/${DATASET_FILE}`, import.meta.url),
    path.join(process.cwd(), "docs", DATASET_FILE),
  ]

  let lastError = null
  for (const candidate of candidates) {
    try {
      return await readFile(candidate)
    } catch (error) {
      lastError = error
    }
  }

  throw new Error(lastError?.message || `Berkas ${DATASET_FILE} tidak dapat dibaca`)
}

function readSheet(sheet) {
  if (!sheet) return []

  const matrix = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    defval: "",
    blankrows: false,
    raw: false,
  })
  if (matrix.length < 2) return []

  const headerRow = matrix[0].map((cell) => asString(cell))
  return matrix
    .slice(1)
    .filter((row) => row.some((cell) => asString(cell) !== ""))
    .map((row) => {
      const record = {}
      headerRow.forEach((column, index) => {
        if (!column) return
        record[column] = asString(row[index])
      })
      return record
    })
}

// FNV-1a sederhana: mengubah string (NIM) menjadi seed 32-bit.
function hashSeed(text) {
  let hash = 2166136261
  const input = String(text || "")
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

// Generator berbenih (mulberry32) agar data turunan konsisten untuk NIM yang sama.
function mulberry32(seed) {
  let state = seed >>> 0
  return function next() {
    state |= 0
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function intInRange(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1))
}

function gradeFromScore(score) {
  if (score >= 85) return "A"
  if (score >= 80) return "A-"
  if (score >= 75) return "B+"
  if (score >= 70) return "B"
  if (score >= 65) return "B-"
  if (score >= 60) return "C+"
  if (score >= 55) return "C"
  if (score >= 45) return "D"
  return "E"
}

const TOTAL_MEETINGS = 16

function buildRecord(record, id) {
  const nim = asString(record["NIM"])
  const name = asString(record["Nama"])
  if (!nim || !name) return null

  const rng = mulberry32(hashSeed(nim))

  const attendanceCount = intInRange(rng, 9, TOTAL_MEETINGS)
  const absentCount = TOTAL_MEETINGS - attendanceCount
  const attendancePercentage =
    Math.round((attendanceCount / TOTAL_MEETINGS) * 10000) / 100
  const attendanceNote =
    attendancePercentage >= 85
      ? "Sangat baik"
      : attendancePercentage >= 75
        ? "Baik"
        : attendancePercentage >= 60
          ? "Cukup"
          : "Perlu perhatian"

  const assignmentScore = intInRange(rng, 55, 100)
  const quizScore = intInRange(rng, 55, 100)
  const projectScore = intInRange(rng, 55, 100)
  const utsScore = intInRange(rng, 50, 100)
  const uasScore = intInRange(rng, 50, 100)
  const attendanceGradeScore = Math.round(attendancePercentage)

  const finalScore =
    Math.round(
      (assignmentScore * 0.15 +
        quizScore * 0.05 +
        projectScore * 0.2 +
        utsScore * 0.2 +
        uasScore * 0.3 +
        attendanceGradeScore * 0.1) *
        100,
    ) / 100

  return {
    id,
    nim,
    name,
    program: asString(record["Program Studi"]),
    // Dataset hanya memuat identitas mahasiswa (tidak ada kolom mata kuliah),
    // sehingga kolom mata kuliah dikosongkan dan hanya kelas nyata yang dipakai.
    courseName: "",
    className: asString(record["Kelas Perkuliahan"]),
    totalMeetings: TOTAL_MEETINGS,
    attendanceCount,
    absentCount,
    attendancePercentage,
    attendanceNote,
    assignmentScore,
    quizScore,
    projectScore,
    utsScore,
    uasScore,
    attendanceGradeScore,
    finalScore,
    grade: gradeFromScore(finalScore),
    passStatus: finalScore >= 60 ? "Lulus" : "Tidak Lulus",
  }
}

export async function GET() {
  try {
    const workbook = XLSX.read(await readDatasetBuffer(), { type: "buffer" })
    const sheet =
      workbook.Sheets[DATASET_SHEET] || workbook.Sheets[workbook.SheetNames[0]]
    const rows = readSheet(sheet)

    const records = []
    for (const row of rows) {
      const built = buildRecord(row, records.length + 1)
      if (built) records.push(built)
    }

    if (records.length === 0) {
      throw new Error("Tidak ada baris data valid pada berkas Excel")
    }

    return Response.json({ source: DATASET_FILE, records })
  } catch (e) {
    return new Response(
      JSON.stringify({
        error: "Gagal membaca dataset simulasi kampus",
        details: e.message,
      }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    )
  }
}
