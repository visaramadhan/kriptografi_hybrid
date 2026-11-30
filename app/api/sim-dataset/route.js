import { readFile } from "node:fs/promises"
import path from "node:path"
import * as XLSX from "xlsx"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// Dataset mahasiswa nyata (FST 2000-2026). Berkas ini berupa satu sheet datar,
// sehingga seluruh kolomnya dipetakan ke 6 tipe data simulasi tanpa sisa.
const DATASET_FILE = "Daftar_Mahasiswa_FST_2000-2026.xlsx"
const DATASET_SHEET = "Data Mahasiswa"

// Pemetaan kolom sheet ke id tipe data simulasi. Setiap kolom dipakai tepat
// sekali agar seluruh data yang tersedia termanfaatkan.
const COLUMN_TO_DATA_TYPE = {
  umum: [
    "Fakultas",
    "Program Studi",
    "NIM",
    "Nama",
    "JK",
    "Agama",
    "Sistem Kuliah",
    "Kelas Mahasiswa",
    "Kelas Perkuliahan",
    "Periode Semester",
    "Status Semester",
    "No.",
  ],
  sensitif: [
    "NIK",
    "Nama Ibu",
    "Tempat Lahir",
    "Tanggal Lahir",
    "Alamat",
    "HP",
    "Email Pribadi",
    "Berkebutuhan Khusus",
  ],
  keuangan: ["Jalur Pendaftaran", "Gelombang", "Periode Masuk", "Status Mahasiswa"],
  nilai: ["Konsentrasi", "Konsentrasi (Mhs)"],
  ijazah: ["Tanggal Lahir Ijazah Elektronik"],
  kredensial: ["Email Kampus"],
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

// Ambil hanya kolom yang termasuk tipe data tertentu dari satu record penuh.
function pickColumns(record, columns) {
  const picked = {}
  for (const column of columns) {
    picked[column] = record[column] ?? ""
  }
  return picked
}

export async function GET() {
  try {
    const workbook = XLSX.read(await readDatasetBuffer(), { type: "buffer" })
    const sheet =
      workbook.Sheets[DATASET_SHEET] || workbook.Sheets[workbook.SheetNames[0]]
    const { records: allRecords } = readSheet(sheet)

    if (allRecords.length === 0) {
      throw new Error("Tidak ada baris data pada berkas Excel")
    }

    const dataTypes = {}
    let total = 0

    for (const [dataTypeId, columns] of Object.entries(COLUMN_TO_DATA_TYPE)) {
      const records = allRecords.map((record) => pickColumns(record, columns))
      dataTypes[dataTypeId] = { sheet: DATASET_SHEET, columns, records }
      total += records.length
    }

    return Response.json({ source: DATASET_FILE, dataTypes })
  } catch (error) {
    return new Response(
      JSON.stringify({
        error: "Gagal membaca dataset simulasi akademik",
        details: error.message,
      }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    )
  }
}
