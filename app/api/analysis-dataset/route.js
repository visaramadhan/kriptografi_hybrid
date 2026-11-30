import { readFile } from "node:fs/promises"
import path from "node:path"
import * as XLSX from "xlsx"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Dataset mahasiswa nyata (FST 2000-2026). Seluruh baris dan kolom dikembalikan
// apa adanya agar halaman analisis dapat memakai semua data yang tersedia.
const DATASET_FILE = "Daftar_Mahasiswa_FST_2000-2026.xlsx"
const DATASET_SHEET = "Data Mahasiswa"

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
  if (!sheet) return { columns: [], records: [] }

  const matrix = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    defval: "",
    blankrows: false,
    raw: false,
  })
  if (matrix.length < 2) return { columns: [], records: [] }

  const headerRow = matrix[0].map((cell) => String(cell ?? "").trim())
  const columns = headerRow.filter(Boolean)

  const records = matrix
    .slice(1)
    .filter((row) => row.some((cell) => String(cell ?? "").trim() !== ""))
    .map((row) => {
      const record = {}
      headerRow.forEach((column, index) => {
        if (!column) return
        record[column] = String(row[index] ?? "").trim()
      })
      return record
    })

  return { columns, records }
}

export async function GET() {
  try {
    const workbook = XLSX.read(await readDatasetBuffer(), { type: "buffer" })
    const sheet =
      workbook.Sheets[DATASET_SHEET] || workbook.Sheets[workbook.SheetNames[0]]
    const { columns, records } = readSheet(sheet)

    if (records.length === 0) {
      throw new Error("Tidak ada baris data pada berkas Excel")
    }

    return Response.json({
      source: DATASET_FILE,
      sheet: DATASET_SHEET,
      columns,
      total: records.length,
      records,
    })
  } catch (error) {
    return new Response(
      JSON.stringify({
        error: "Gagal membaca dataset mahasiswa",
        details: error.message,
      }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    )
  }
}
