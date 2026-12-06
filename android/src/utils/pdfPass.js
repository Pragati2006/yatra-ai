/**
 * Android Booking PDF Download & Share/Open Helper.
 * Fetches authorized PDF bytes from /api/yatra/booking/{booking_id}/pdf,
 * writes to device storage via expo-file-system/legacy, and triggers Share/Open.
 */

import { Platform, Share, Linking } from 'react-native';
import { fetchBookingPdf } from '../services/api';

export async function downloadAndShareBookingPdf(
  bookingOrId,
  {
    fetchPdf = fetchBookingPdf,
    fileSystem = null,
    shareFn = null,
    openUrlFn = null,
    onProgress = null,
  } = {}
) {
  const bookingId =
    typeof bookingOrId === 'string'
      ? bookingOrId.trim()
      : String(bookingOrId?.booking_id || bookingOrId?.reference || '').trim();

  if (!bookingId) {
    throw new Error('Booking reference ID is missing.');
  }

  if (typeof onProgress === 'function') onProgress('downloading');

  const pdfPayload = await fetchPdf(bookingId);
  if (!pdfPayload || !pdfPayload.base64) {
    throw new Error('PDF document payload was empty.');
  }

  const fsMod = fileSystem || require('expo-file-system/legacy');
  if (!fsMod) {
    throw new Error('Device filesystem module is unavailable.');
  }

  const baseDir = fsMod.documentDirectory || fsMod.cacheDirectory;
  if (!baseDir) {
    throw new Error('Device document storage directory is unavailable.');
  }

  const rawSafeId = bookingId.replace(/[^A-Za-z0-9_-]/g, '') || 'Reference';
  const rawProvidedName = typeof pdfPayload.filename === 'string' ? pdfPayload.filename.split(/[\\/]/).pop() : '';
  const sanitizedProvidedName = rawProvidedName
    ? rawProvidedName.replace(/[^A-Za-z0-9_.-]/g, '').replace(/^\.+/, '')
    : '';
  const safeFilename = sanitizedProvidedName && sanitizedProvidedName.toLowerCase().endsWith('.pdf')
    ? sanitizedProvidedName
    : `Pilgrim_Pass_${rawSafeId}.pdf`;
  const fileUri = `${baseDir}${safeFilename}`;
  const encoding = fsMod.EncodingType?.Base64 || 'base64';

  await fsMod.writeAsStringAsync(fileUri, pdfPayload.base64, { encoding });

  let shareUri = fileUri;
  if (Platform.OS === 'android' && typeof fsMod.getContentUriAsync === 'function') {
    try {
      shareUri = await fsMod.getContentUriAsync(fileUri);
    } catch {
      shareUri = fileUri;
    }
  }

  if (typeof onProgress === 'function') onProgress('sharing');

  const doShare = shareFn || ((opts) => Share.share(opts));
  let openedOrShared = false;
  try {
    await doShare({
      title: `Yatra AI Pass - ${bookingId}`,
      message: `Yatra AI Simulated Pilgrimage Pass (${bookingId}) — Demo Only (Not an official Shrine Board ticket)`,
      url: shareUri,
    });
    openedOrShared = true;
  } catch {
    const doOpen = openUrlFn || ((u) => Linking.openURL(u));
    try {
      await doOpen(shareUri);
      openedOrShared = true;
    } catch {
      openedOrShared = false;
    }
  }

  if (typeof onProgress === 'function') onProgress('done');

  return {
    ok: true,
    bookingId,
    filename: safeFilename,
    fileUri,
    shareUri,
    byteLength: pdfPayload.byteLength || 0,
    openedOrShared,
  };
}

export default {
  downloadAndShareBookingPdf,
};

