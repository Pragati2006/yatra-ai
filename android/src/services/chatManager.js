/**
 * android/src/services/chatManager.js
 *
 * Persistent App-Level Chat & Generation Manager for Yatra AI Android.
 *
 * Architectural Guarantee:
 * - Submitting a prompt initiates a background request that continues even if
 *   the user navigates away to Booking, Transport, Accommodation, Destinations, or Weather.
 * - Navigating back to the Assistant immediately restores the ongoing generation or completed response.
 * - Starting a "New Chat" cleanly isolates the new session without corrupting past conversations.
 */

import {
  sendChatMessage,
  saveConversation,
  getChatHistory,
  getMobileAuthUserId,
  getMobileGuestSessionId,
} from './api.js';
import {
  buildAiConsentScope,
  clearInvalidMobileAiConsentRecord,
  extractAiConsentRequiredError,
} from '../utils/privacyConfig.js';
import {
  saveLocalChatMessages,
  saveLocalGuestConversation,
  getAuthToken,
  getGuestSessionToken,
  getLocalChatMessages,
} from '../utils/storage.js';
import { resolveDestinationImages } from '../utils/destinationImages.js';
import { normalizeChatBookingHandoff } from '../utils/bookingHandoff.js';

export const INITIAL_WELCOME_MESSAGE = {
  id: 'welcome-1',
  role: 'assistant',
  content:
    'Jai Mata Di! Welcome to Yatra AI — your intelligent pilgrimage guide for Shri Mata Vaishno Devi Ji.\n\nI can assist you with:\n- **Darshan & Aarti Timings**\n- **Live Elevation-Aware Weather**\n- **Train, Bus & Helicopter Schedules**\n- **Verified Accommodation & Shrine Board Bhawans**\n- **Guided Booking Simulation**\n\nHow may I assist your holy pilgrimage today?',
  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
};

class ChatManager {
  constructor() {
    this.activeSessionId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this.messages = [INITIAL_WELCOME_MESSAGE];
    this.isGenerating = false;
    this.activeTripRequest = null;
    this.consentRequired = null;
    this.listeners = new Set();
    this.activePromise = null;
  }

  /**
   * Returns a snapshot of the current manager state
   */
  getState() {
    return {
      activeSessionId: this.activeSessionId,
      messages: [...this.messages],
      isGenerating: this.isGenerating,
      activeTripRequest: this.activeTripRequest,
      consentRequired: this.consentRequired,
    };
  }

  clearConsentRequired() {
    this.consentRequired = null;
    this.notify();
  }

  /**
   * Subscribes a component (e.g. ChatScreen) to state updates.
   * Returns an unsubscribe function.
   */
  subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    this.listeners.add(listener);
    // Immediately emit current state to newly attached listener
    try {
      listener(this.getState());
    } catch {
      // ignore
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  notify() {
    const snapshot = this.getState();
    this.listeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch {
        // ignore subscriber errors
      }
    });
  }

  /**
   * Starts a clean new chat session without contaminating previous conversations
   */
  startNewChat() {
    this.activeSessionId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this.messages = [INITIAL_WELCOME_MESSAGE];
    this.isGenerating = false;
    this.activeTripRequest = null;
    this.consentRequired = null;
    this.notify();
  }

  async handleConversationDeleted(conversationId) {
    const cleanId = typeof conversationId === 'string' ? conversationId.trim() : '';
    if (!cleanId || this.activeSessionId !== cleanId) return false;
    this.startNewChat();
    try {
      await saveLocalChatMessages([INITIAL_WELCOME_MESSAGE]);
    } catch {
      // non-fatal local reset error
    }
    return true;
  }

  setActiveSessionId(sessionId) {
    if (typeof sessionId === 'string' && sessionId.trim()) {
      this.activeSessionId = sessionId.trim();
      this.notify();
    }
  }

  /**
   * Loads an existing conversation session
   */
  async loadConversation(sessionId, initialMessages = null, tripRequest = null) {
    if (!sessionId) return;
    this.activeSessionId = sessionId;
    if (tripRequest) {
      this.activeTripRequest = tripRequest;
    }

    if (Array.isArray(initialMessages) && initialMessages.length > 0) {
      this.messages = this.formatIncomingMessages(initialMessages);
      this.notify();
      return;
    }

    try {
      const [authTok, guestTok] = await Promise.all([
        typeof getAuthToken === 'function' ? getAuthToken() : null,
        typeof getGuestSessionToken === 'function' ? getGuestSessionToken(sessionId) : null,
      ]);
      if (!authTok && !guestTok) {
        this.notify();
        return;
      }
      const data = await getChatHistory(sessionId);
      if (data && data.messages && data.messages.length > 0) {
        this.messages = this.formatIncomingMessages(data.messages);
      }
      if (data && data.trip_request) {
        this.activeTripRequest = data.trip_request;
      }
    } catch {
      // keep current or fallback
    }
    this.notify();
  }

  formatIncomingMessages(rawList) {
    if (!Array.isArray(rawList) || rawList.length === 0) return [INITIAL_WELCOME_MESSAGE];
    return rawList
      .map((m, idx) => {
        if (!m) return null;
        const compactPlan = m.plan
          ? {
              budget_evaluation: {
                grand_total:
                  m.plan.budget_evaluation?.grand_total ??
                  m.recommendation?.estimated_total_budget ??
                  null,
              },
              itinerary: m.itinerary || m.plan.itinerary || null,
            }
          : null;
        const compactRecommendation = m.recommendation
          ? {
              profile: m.recommendation.profile || null,
              suggested_places: Array.isArray(m.recommendation.suggested_places)
                ? m.recommendation.suggested_places
                : [],
              estimated_total_budget:
                m.recommendation.estimated_total_budget ||
                m.plan?.budget_evaluation?.grand_total ||
                null,
            }
          : null;
        const compactRequest = m.request
          ? {
              origin: m.request.origin || null,
              destination: m.request.destination || null,
              start_date: m.request.start_date || null,
              end_date: m.request.end_date || null,
              duration_days: m.request.duration_days || null,
              pax: m.request.pax || null,
              group_type: m.request.group_type || null,
            }
          : null;

        let destImages =
          Array.isArray(m.destination_images) && m.destination_images.length > 0
            ? m.destination_images.slice(0, 6)
            : Array.isArray(m.metadata?.destination_images) && m.metadata.destination_images.length > 0
            ? m.metadata.destination_images.slice(0, 6)
            : Array.isArray(m.meta?.destination_images) && m.meta.destination_images.length > 0
            ? m.meta.destination_images.slice(0, 6)
            : null;

        let matchedDest =
          m.matched_destination ||
          m.metadata?.matched_destination ||
          m.meta?.matched_destination ||
          null;

        return {
          id: m.id || `msg-${idx}-${Date.now()}`,
          role: m.role || 'assistant',
          content: m.content || '',
          recommendation: compactRecommendation,
          itinerary: m.itinerary || (compactPlan ? compactPlan.itinerary : null),
          plan: compactPlan,
          request: compactRequest,
          destination_images: destImages,
          matched_destination: matchedDest,
          detected_language:
            m.detected_language ||
            m.metadata?.detected_language ||
            m.meta?.detected_language ||
            null,
          response_language:
            m.response_language ||
            m.metadata?.response_language ||
            m.meta?.response_language ||
            null,
          tts_locale:
            m.tts_locale ||
            m.metadata?.tts_locale ||
            m.meta?.tts_locale ||
            null,
          bookingHandoff: m.bookingHandoff || m.booking_handoff || null,
          booking_handoff: m.booking_handoff || m.bookingHandoff || null,
          action: m.action || null,
          status: m.status || null,
          timestamp:
            m.timestamp ||
            (m.created_at
              ? new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })),
        };
      })
      .filter(Boolean);
  }

  _resolveErrorLang(conversationLanguage, text = '') {
    const pref = String(conversationLanguage || '').trim().toLowerCase().replace(/_/g, '-');
    const isExactTag = (short, aliases) =>
      pref === short || pref.startsWith(`${short}-`) || aliases.includes(pref);

    if (isExactTag('hi', ['hindi', 'हिन्दी', 'हिंदी'])) return 'hi';
    if (isExactTag('ur', ['urdu', 'اردو'])) return 'ur';
    if (isExactTag('pa', ['punjabi', 'ਪੰਜਾਬੀ'])) return 'pa';
    if (isExactTag('as', ['assamese', 'অসমীয়া', 'असमिया'])) return 'as';
    if (isExactTag('ta', ['tamil', 'தமிழ்', 'तमिल'])) return 'ta';
    if (isExactTag('te', ['telugu', 'తెలుగు', 'तेलुगु'])) return 'te';
    if (isExactTag('en', ['english'])) return 'en';

    const rawText = String(text || '');
    if (/[\u0900-\u0963\u0966-\u097F]/.test(rawText)) return 'hi';
    if (/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(rawText)) return 'ur';
    if (/[\u0A00-\u0A7F]/.test(rawText)) return 'pa';
    if (/[\u0980-\u09FF]/.test(rawText)) {
      const hasAsDistinctive = /[\u09F0\u09F1]/.test(rawText);
      const hasBnExclusive = /(?:আমি|আপনি|বাংলায়?|করুন|করতে|কোথায়|কেমন|আবহাওয়া|বলুন|কীভাবে|দয়া\s*করে|ভালো|নমস্কার|ট্রেন)/.test(rawText);
      const hasAsCue = /(?:মই|আপুনি|অসমীয়া|কেনেকুৱা|বতৰ|ভাড়া|কৰক|কৰিব|নমস্কাৰ|সহায়|যাত্ৰা|ট্ৰেইন|দৰ্শন|মন্দিৰ|ধন্যবাদ)/.test(rawText);
      if (hasAsDistinctive || (hasAsCue && !hasBnExclusive)) return 'as';
      return 'en';
    }
    if (/[\u0B80-\u0BFF]/.test(rawText)) return 'ta';
    if (/[\u0C00-\u0C7F]/.test(rawText)) return 'te';
    return 'en';
  }

  /**
   * Sends a prompt to the backend AI assistant.
   * Runs in the background and continues persisting even if the user navigates away.
   */
  async sendMessage(text, conversationLanguage = null) {
    if (!text || !text.trim()) return;
    const cleanText = text.trim();
    const currentSession = this.activeSessionId;

    const userMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: cleanText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    this.messages = [...this.messages, userMessage];
    this.isGenerating = true;
    this.notify();

    try {
      const response = await sendChatMessage(cleanText, currentSession, conversationLanguage);

      // Verify that this manager is still on the same session
      if (this.activeSessionId === currentSession && response && response.response) {
        if (response.session_id) {
          this.activeSessionId = response.session_id;
        }
        if (response.request) {
          this.activeTripRequest = response.request;
        }

        const backendHandoff = response.booking_handoff || response.bookingHandoff || null;
        const hasBooking =
          response.action === 'NAVIGATE_TO_BOOKING' ||
          response.status === 'NAVIGATE_TO_BOOKING' ||
          Boolean(backendHandoff) ||
          cleanText.toLowerCase().includes('book') ||
          cleanText.toLowerCase().includes('parchi') ||
          cleanText.toLowerCase().includes('ticket') ||
          cleanText.toLowerCase().includes('helicopter') ||
          response.response.toLowerCase().includes('booking handoff') ||
          response.response.toLowerCase().includes('parchi');

        // Compact massive nested backend responses to avoid Hermes OOM & Android SQLite CursorWindow crash
        const compactPlan = response.plan
          ? {
              selected_option: response.selected_option || response.plan.selected_option || null,
              hotel: response.hotel || response.plan.hotel || null,
              budget_evaluation: {
                grand_total:
                  response.plan.budget_evaluation?.grand_total ??
                  response.recommendation?.estimated_total_budget ??
                  null,
              },
              itinerary: response.itinerary || response.plan.itinerary || null,
            }
          : null;

        const compactRecommendation = response.recommendation
          ? {
              profile: response.recommendation.profile || null,
              suggested_places: Array.isArray(response.recommendation.suggested_places)
                ? response.recommendation.suggested_places
                : [],
              estimated_total_budget:
                response.recommendation.estimated_total_budget ??
                response.plan?.budget_evaluation?.grand_total ??
                null,
            }
          : null;

        const compactRequest = response.request
          ? {
              origin: response.request.origin || null,
              destination: response.request.destination || null,
              start_date: response.request.start_date || null,
              end_date: response.request.end_date || null,
              return_date: response.request.return_date || null,
              duration_days: response.request.duration_days ?? null,
              hotel_nights: response.request.hotel_nights ?? null,
              pax: response.request.pax ?? null,
              adult_count: response.request.adult_count ?? null,
              child_count: response.request.child_count ?? null,
              senior_count: response.request.senior_count ?? null,
              group_type: response.request.group_type || null,
              total_budget: response.request.total_budget ?? response.request.budget ?? null,
              mode: response.request.mode || null,
              hotel_selected: response.request.hotel_selected,
              transport_selected: response.request.transport_selected,
              own_vehicle: response.request.own_vehicle,
              hotel_category: response.request.hotel_category || response.request.accommodation_preference || null,
              pilgrims: Array.isArray(response.request.pilgrims) ? response.request.pilgrims : [],
              primary_contact: response.request.primary_contact || null,
              _explicit_fields: Array.isArray(response.request._explicit_fields) ? response.request._explicit_fields : [],
            }
          : null;

        let destImages = null;
        let destMeta = null;

        // Respect backend response: if backend explicitly provided destination_images array, honor it
        if (Array.isArray(response.destination_images)) {
          destImages = response.destination_images.length > 0 ? response.destination_images.slice(0, 6) : null;
          destMeta = response.matched_destination || null;
        } else {
          // Offline mock or legacy backend without destination_images field: resolve locally
          const localResolved = resolveDestinationImages(cleanText, response.response);
          if (localResolved) {
            destImages = localResolved.images;
            destMeta = localResolved.destination;
          }
        }

        const handoffLang = this._resolveErrorLang(response.response_language || conversationLanguage, cleanText);
        const handoffLabels = {
          en: {
            title: 'Ready to proceed with Parchi / Service Booking?',
            service: 'Vaishno Devi Yatra Registration',
          },
          hi: {
            title: 'क्या आप पर्ची / सेवा बुकिंग के लिए आगे बढ़ना चाहते हैं?',
            service: 'वैष्णो देवी यात्रा पंजीकरण',
          },
          ur: {
            title: 'کیا آپ پرچی / سروس بکنگ کے لیے آگے بڑھنا چاہتے ہیں؟',
            service: 'ویشنو دیوی یاترا رجسٹریشن',
          },
          pa: {
            title: 'ਕੀ ਤੁਸੀਂ ਪਰਚੀ / ਸੇਵਾ ਬੁਕਿੰਗ ਲਈ ਅੱਗੇ ਵਧਣਾ ਚਾਹੁੰਦੇ ਹੋ?',
            service: 'ਵੈਸ਼ਨੋ ਦੇਵੀ ਯਾਤਰਾ ਰਜਿਸਟ੍ਰੇਸ਼ਨ',
          },
          as: {
            title: 'আপুনি পৰ্চি / সেৱা বুকিঙৰ বাবে আগবাঢ়িবলৈ সাজু নে?',
            service: 'বৈষ্ণো দেৱী যাত্ৰা পঞ্জীয়ন',
          },
          ta: {
            title: 'பர்ச்சி / சேவை முன்பதிவுக்குத் தொடரத் தயாரா?',
            service: 'வைஷ்ணோ தேவி யாத்திரை பதிவு',
          },
          te: {
            title: 'పర్చి / సేవా బుకింగ్‌తో ముందుకు వెళ్లడానికి సిద్ధంగా ఉన్నారా?',
            service: 'వైష్ణో దేవి యాత్ర నమోదు',
          },
        }[handoffLang];

        const structuredHandoff = hasBooking
          ? {
              ...normalizeChatBookingHandoff(response, {
                session_id: this.activeSessionId,
                request: compactRequest,
              }),
              ...handoffLabels,
            }
          : null;

        const aiMessage = {
          id: `ai-${Date.now()}`,
          role: 'assistant',
          content: response.response,
          action: response.action || null,
          status: response.status || null,
          isLiveTurnHandoff:
            response.action === 'NAVIGATE_TO_BOOKING' || response.status === 'NAVIGATE_TO_BOOKING',
          recommendation: compactRecommendation,
          itinerary: response.itinerary || (compactPlan ? compactPlan.itinerary : null),
          plan: compactPlan,
          request: compactRequest,
          selected_option: response.selected_option || compactPlan?.selected_option || null,
          hotel: response.hotel || compactPlan?.hotel || null,
          destination_images: destImages,
          matched_destination: destMeta,
          detected_language: response.detected_language || null,
          response_language: response.response_language || null,
          tts_locale: response.tts_locale || null,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          bookingHandoff: structuredHandoff,
          booking_handoff: backendHandoff || structuredHandoff,
        };

        this.messages = [...this.messages, aiMessage];
        this.isGenerating = false;
        this.notify();

        // Persist messages in local and remote stores
        this.persistMessages(this.messages, this.activeSessionId, this.activeTripRequest);
        return aiMessage;
      }
    } catch (err) {
      if (this.activeSessionId === currentSession) {
        const consentErr = extractAiConsentRequiredError(err);
        if (consentErr) {
          const authUid = typeof getMobileAuthUserId === 'function' ? getMobileAuthUserId() : null;
          const guestIdentitySid = !authUid ? await getMobileGuestSessionId().catch(() => null) : null;
          const invalidScope = buildAiConsentScope({
            userId: authUid,
            sessionId: !authUid ? (guestIdentitySid || currentSession) : null,
          });
          await clearInvalidMobileAiConsentRecord(invalidScope).catch(() => {});
          this.messages = this.messages.filter((m) => m.id !== userMessage.id);
          this.isGenerating = false;
          this.consentRequired = {
            prompt: cleanText,
            sessionId: currentSession,
            message: consentErr.message,
            requiredVersion: consentErr.requiredVersion || null,
            timestamp: Date.now(),
          };
          this.notify();
          return { consentRequired: true, consentError: consentErr };
        }

        const isNetworkIssue =
          err.name === 'AbortError' ||
          (err.message &&
            (err.message.includes('Network') ||
              err.message.includes('timed out') ||
              err.message.includes('Failed to fetch') ||
              err.message.includes('offline')));

        const errLang = this._resolveErrorLang(conversationLanguage, cleanText);
        const networkErrorMessages = {
          en: '⚠️ Could not reach the Yatra AI pilgrimage server. Please verify your connection or backend URL.',
          hi: '⚠️ Yatra AI सेवा से संपर्क नहीं हो सका। कृपया अपना इंटरनेट कनेक्शन जांचें और पुनः प्रयास करें।',
          ur: '⚠️ Yatra AI سرور سے رابطہ نہیں ہو سکا۔ براہ کرم اپنا انٹرنیٹ کنکشن چیک کریں اور دوبارہ کوشش کریں۔',
          pa: '⚠️ Yatra AI ਸਰਵਰ ਨਾਲ ਸੰਪਰਕ ਨਹੀਂ ਹੋ ਸਕਿਆ। ਕਿਰਪਾ ਕਰਕੇ ਆਪਣਾ ਇੰਟਰਨੈੱਟ ਕੁਨੈਕਸ਼ਨ ਚੈੱਕ ਕਰੋ ਅਤੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
          as: '⚠️ Yatra AI তীৰ্থযাত্ৰা ছাৰ্ভাৰৰ সৈতে সংযোগ স্থাপন কৰিব পৰা নগ’ল। অনুগ্ৰহ কৰি আপোনাৰ ইণ্টাৰনেট সংযোগ বা বেকএণ্ড URL পৰীক্ষা কৰি পুনৰ চেষ্টা কৰক।',
          ta: '⚠️ Yatra AI யாத்திரை சேவையகத்தைத் தொடர்பு கொள்ள முடியவில்லை. உங்கள் இணைய இணைப்பு அல்லது பின்தள URL-ஐச் சரிபார்த்து மீண்டும் முயற்சிக்கவும்.',
          te: '⚠️ Yatra AI యాత్రా సర్వర్‌ను సంప్రదించలేకపోయాము. దయచేసి మీ ఇంటర్నెట్ కనెక్షన్ లేదా బ్యాకెండ్ URL ను తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.',
        };
        const genericErrorMessages = {
          en: `⚠️ ${err.message || 'An error occurred while communicating with Yatra AI.'}`,
          hi: '⚠️ Yatra AI से उत्तर प्राप्त करने में अस्थायी त्रुटि हुई। कृपया पुनः प्रयास करें।',
          ur: '⚠️ Yatra AI سے جواب حاصل کرنے میں عارضی خرابی پیش آگئی۔ براہ کرم دوبارہ کوشش کریں۔',
          pa: '⚠️ Yatra AI ਤੋਂ ਜਵਾਬ ਪ੍ਰਾਪਤ ਕਰਨ ਵਿੱਚ ਅਸਥਾਈ ਗੜਬੜ ਆਈ। ਕਿਰਪਾ ਕਰਕੇ ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰੋ।',
          as: '⚠️ Yatra AI ৰ পৰা উত্তৰ পাওঁতে অস্থায়ী সমস্যা হৈছে। অনুগ্ৰহ কৰি পুনৰ চেষ্টা কৰক।',
          ta: '⚠️ Yatra AI-இடமிருந்து பதில் பெறுவதில் தற்காலிகப் பிழை ஏற்பட்டது. தயவுசெய்து மீண்டும் முயற்சிக்கவும்.',
          te: '⚠️ Yatra AI నుండి సమాధానం పొందడంలో తాత్కాలిక లోపం ఏర్పడింది. దయచేసి మళ్లీ ప్రయత్నించండి.',
        };

        const errorMsg = {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: isNetworkIssue ? networkErrorMessages[errLang] : genericErrorMessages[errLang],
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };

        this.messages = [...this.messages, errorMsg];
        this.isGenerating = false;
        this.notify();
      }
    }
  }

  async persistMessages(msgs, sid, tripReq) {
    if (!msgs || msgs.length <= 1 || !sid) return;

    try {
      await saveLocalChatMessages(msgs);
      const firstUserMsg = msgs.find((m) => m.role === 'user');
      const title = firstUserMsg?.content
        ? firstUserMsg.content.slice(0, 45) + (firstUserMsg.content.length > 45 ? '...' : '')
        : 'Pilgrimage Consultation';

      await saveLocalGuestConversation({
        conversation_id: sid,
        title,
        messages: msgs,
        trip_request: tripReq,
        preview: firstUserMsg?.content || 'Pilgrimage consultation with Yatra AI',
      });

      const token = await getAuthToken();
      if (token) {
        await saveConversation(title, msgs, sid, tripReq, null);
      }
    } catch {
      // non-fatal persistence failure
    }
  }
}

// Global Singleton Instance
export const chatManager = new ChatManager();
export default chatManager;
