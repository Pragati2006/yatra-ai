/**
 * frontend/src/utils/pdfGenerator.js
 * Generates an authentic, standards-compliant PDF 1.4 file for Demo Pilgrim Yatra Passes
 * without any external npm dependencies.
 */

import { getLocalTodayIsoDate } from './bookingDates.js';

export function generatePilgrimPassPDF(bookingData, bookingSummary = {}) {
  const tr = bookingSummary?.option?.transport || bookingSummary?.option?.flight || {};
  const slot = bookingSummary?.option?.slot || {};
  const hotel = bookingSummary?.hotel;

  const bid = String(bookingData?.booking_id || 'VD-RPA-DEMO').replace(/[^\w-]/g, '');
  const userName = String(bookingData?.user_name || bookingData?.email || 'Registered Pilgrim Devotee');
  const pax = String(bookingData?.pax_count || bookingSummary?.pax || 1);
  const slotDate = String(bookingData?.slot_date || slot.slot_date || getLocalTodayIsoDate());
  const category = String(bookingData?.category || slot.category || 'Normal Darshan');
  const slotTime = String(bookingData?.slot_time || slot.slot_time || 'Morning Slot (06:00)');
  const origin = bookingSummary?.origin || 'Origin Pending';
  const transport = String(bookingData?.transport_info || `${tr.operator || tr.name || 'Express Service'} (${tr.mode || 'Train'}) from ${origin}`);
  const hotelName = String(bookingData?.hotel_name || (hotel ? hotel.name : 'Accommodation not selected'));
  const priceVal = bookingData?.total_price || bookingSummary?.total_price || 0;
  const totalPrice = `INR ${Number(priceVal).toLocaleString('en-IN')}`;

  const escapePdf = (str) => {
    return String(str || '')
      .replace(/₹/g, 'INR ')
      .replace(/\u2794/g, '->')
      .replace(/\u2713/g, '[X]')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2300}-\u{23FF}\u{2B50}\u{2B55}\u{FE0F}]/gu, '')
      .replace(/\\/g, '\\\\')
      .replace(/\(/g, '\\(')
      .replace(/\)/g, '\\)');
  };

  const streamLines = [
    'BT',
    '/F1 17 Tf 50 740 Td (YATRA AI - SIMULATED ITINERARY REFERENCE PASS) Tj',
    '/F2 9 Tf 0 -20 Td (DEMO SIMULATION ONLY -- NOT AN OFFICIAL SHRINE BOARD BOOKING -- NOT VALID FOR ENTRY) Tj',
    `/F1 13 Tf 0 -35 Td (SIMULATED BOOKING REFERENCE: ${escapePdf(bid)}) Tj`,
    '/F2 10 Tf 0 -22 Td (Status: SIMULATED_ISSUED   |   Demo Workflow Completed [X]) Tj',
    '/F1 11 Tf 0 -30 Td (PILGRIM & DARSHAN PARTICULARS:) Tj',
    `/F2 10 Tf 0 -18 Td (Primary Devotee: ${escapePdf(userName)}     Total Devotees: ${escapePdf(pax)} Pilgrim(s)) Tj`,
    `/F2 10 Tf 0 -18 Td (Darshan Date: ${escapePdf(slotDate)}     Category: ${escapePdf(category)}) Tj`,
    `/F2 10 Tf 0 -18 Td (Planned Slot Window: ${escapePdf(slotTime)}) Tj`,
    '/F1 11 Tf 0 -28 Td (PLANNED LOGISTICS & ACCOMMODATION SUMMARY:) Tj',
    `/F2 10 Tf 0 -18 Td (Travel Service: ${escapePdf(transport)}) Tj`,
    `/F2 10 Tf 0 -18 Td (Accommodation: ${escapePdf(hotelName)}) Tj`,
    `/F2 10 Tf 0 -18 Td (Simulated Amount: ${escapePdf(totalPrice)} [Sandbox Mode - INR 0 Live Bank Charge]) Tj`,
    '/F1 11 Tf 0 -30 Td (IMPORTANT SIMULATION & BOOKING NOTICE:) Tj',
    '/F2 9 Tf 0 -16 Td (1. NOT VALID FOR ENTRY: This reference does not issue RFID Access Cards or guarantee any service.) Tj',
    '/F2 9 Tf 0 -14 Td (2. Complete real Shrine Board Yatra Parchi / Helicopter tickets only at maavaishnodevi.org.) Tj',
    '/F2 9 Tf 0 -14 Td (3. Complete real train/bus/hotel bookings on authorized portals such as irctc.co.in.) Tj',
    '/F2 9 Tf 0 -25 Td (DEMO SIMULATION NOTICE: Local educational prototype output -- NOT an official booking document.) Tj',
    '/F1 11 Tf 0 -25 Td (Jai Mata Di! May Maa Vaishno Devi bless you and your family with peace and happiness.) Tj',
    'ET',
  ];

  const streamContent = streamLines.join('\n') + '\n';
  const streamLen = streamContent.length;

  const lines = [
    '%PDF-1.4',
    '1 0 obj',
    '<< /Type /Catalog /Pages 2 0 R >>',
    'endobj',
    '2 0 obj',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    'endobj',
    '3 0 obj',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    'endobj',
    '4 0 obj',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
    'endobj',
    '5 0 obj',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    'endobj',
    '6 0 obj',
    `<< /Length ${streamLen} >>`,
    'stream',
    `${streamContent}endstream`,
    'endobj',
  ];

  const body = lines.join('\n') + '\n';

  const offsets = [0];
  for (let i = 1; i <= 6; i++) {
    offsets.push(body.indexOf(`${i} 0 obj`));
  }

  let xref = 'xref\n0 7\n0000000000 65535 f \n';
  for (let i = 1; i <= 6; i++) {
    const offStr = String(offsets[i]).padStart(10, '0');
    xref += `${offStr} 00000 n \n`;
  }

  const xrefPos = body.length;
  const trailer = `trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  const pdfString = body + xref + trailer;

  const buffer = new Uint8Array(pdfString.length);
  for (let i = 0; i < pdfString.length; i++) {
    buffer[i] = pdfString.charCodeAt(i) & 0xff;
  }

  const blob = new Blob([buffer], { type: 'application/pdf' });
  triggerBlobDownload(blob, `Pilgrim_Pass_${bid}.pdf`);
}

export function triggerBlobDownload(blob, filename) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename || 'Pilgrim_Pass.pdf';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Downloads the authentic pilgrim pass PDF.
 * First attempts backend retrieval if a fetchPdf function is provided and booking_id is valid.
 * Seamlessly falls back to client-side PDF generation if backend retrieval fails,
 * is unauthorized (401), the booking record is not yet in cloud persistence (404),
 * network is disconnected, or the server response is not a valid PDF.
 */
export async function downloadPilgrimPassPDF(bookingData, bookingSummary = {}, { fetchPdf = null } = {}) {
  const bid = String(bookingData?.booking_id || 'VD-RPA-DEMO').replace(/[^\w-]/g, '');

  if (fetchPdf && typeof fetchPdf === 'function' && bookingData?.booking_id) {
    try {
      const blob = await fetchPdf(bookingData.booking_id);
      if (blob && blob.size > 20) {
        let isPdf = false;
        try {
          const head = await blob.slice(0, 5).text();
          isPdf = head.startsWith('%PDF-');
        } catch {
          isPdf = blob.type === 'application/pdf';
        }

        if (isPdf) {
          triggerBlobDownload(blob, `Pilgrim_Pass_${bid}.pdf`);
          return { source: 'backend', success: true };
        }
      }
    } catch (err) {
      console.info('Backend PDF download unavailable or unauthorized, falling back to local PDF generator:', err?.message || err);
    }
  }

  // Client-side fallback generator
  generatePilgrimPassPDF(bookingData, bookingSummary);
  return { source: 'client', success: true };
}
