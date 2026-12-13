"use strict";
/* PYQVerse SPA — framework-free, talks to the Flask JSON API.
   Public landing with real counts + try-a-question,
   dashboard, revision, library, mock, mistakes, bookmarks, stats. */
const $app = document.getElementById("app");
const $nav = document.getElementById("mainnav");
const $bottom = document.getElementById("bottomnav");
const $userbox = document.getElementById("userbox");

let TOKEN = localStorage.getItem("pyqverse_token") || null;
let USER = null;
const earlyAccess = () => !!(USER && USER.early_access);
let EXAMS = null;
let EXAM_CATEGORIES = null;  // category -> exams tree from the API (incl. coming-soon)
let OVERVIEW = null;

const ICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="currentColor"/></svg>',
  flame: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c4 0 7-2.9 7-6.8 0-3-1.8-5-3.2-6.7C14.4 6.7 13 5 13 2c-3 2-4.6 4.3-4.7 7C7.3 8.2 6.5 7 6 5.5 4.9 7.3 4 9.2 4 11.4 4 17 7.6 22 12 22z"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m12 3 2.7 5.6 6.1.8-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.4l6.1-.8z"/></svg>',
  layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  cards: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="3" y="6" width="14" height="15" rx="2"/><path d="M7 6V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-2"/></svg>',
  notebook: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M5 3h13a1 1 0 0 1 1 1v17H6a2 2 0 0 1-2-2z"/><path d="M4 17a2 2 0 0 1 2-2h13"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17.5v.5"/></svg>',
  trophy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0z"/><path d="M7 6H4a1 1 0 0 0-1 1c0 2.2 1.8 4 4 4M17 6h3a1 1 0 0 1 1 1c0 2.2-1.8 4-4 4"/></svg>',
};


/* ---------------- i18n: English / Hindi (Devanagari) ----------------
   UI strings in this file are written in English. When Hindi is chosen,
   exact-match dictionary entries (plus a few anchored patterns for
   sentences with numbers/names) are applied to text nodes and to
   placeholder/title/aria-label/alt/label attributes. Question text,
   options, solutions, notes/flashcard content and exam/subject/chapter
   or user names are never translated: they do not match the dictionary
   and content containers are skipped explicitly below. */
let currentLang = (() => {
  try {
    const saved = localStorage.getItem("pyqverse-lang") ||
      localStorage.getItem("pyqverse_lang");
    if (saved === "hi" || saved === "en") return saved;
  } catch (e) { /* storage unavailable */ }
  return /^hi\b/i.test(navigator.language || "") ? "hi" : "en";
})();
document.documentElement.lang = currentLang;

const I18N_HI = {
  /* Chrome, nav, footer */
  "Home": "होम", "Chapters": "अध्याय", "Daily": "रोज़ का",
  "Revision": "दोहराव", "Library": "लाइब्रेरी", "Tests": "टेस्ट",
  "Flashcards": "फ्लैशकार्ड", "Notes": "नोट्स", "Papers": "पेपर",
  "Planner": "प्लानर", "Notebooks": "नोटबुक", "Mistakes": "गलतियाँ",
  "Leaderboard": "लीडरबोर्ड", "Stats": "आंकड़े","More": "और", "Log in": "लॉग इन",
  "Log out": "लॉग आउट", "Sign up free": "मुफ़्त साइन अप करें",
  "Free": "मुफ़्त", "Pro": "प्रो", "Light mode": "लाइट मोड",
  "Dark mode": "डार्क मोड", "Switch to light mode": "लाइट मोड पर जाएँ",
  "Switch to dark mode": "डार्क मोड पर जाएँ",
  "PYQVerse home": "PYQVerse होम", "Primary": "मुख्य",
  "Your Profile": "आपकी प्रोफ़ाइल", "Your account": "आपका खाता",
  "Your profile": "आपकी प्रोफ़ाइल", "Change password": "पासवर्ड बदलें",
  "Current password": "वर्तमान पासवर्ड", "New password": "नया पासवर्ड",
  "Confirm new password": "नया पासवर्ड फिर से लिखें",
  "See my stats": "मेरे आंकड़े देखें",
  "Email verified ✓": "ईमेल सत्यापित ✓",
  "Full access — free": "पूरा एक्सेस — मुफ़्त",
  "Mobile": "मोबाइल", "More sections": "और सेक्शन",
  "Loading PYQVerse…": "PYQVerse लोड हो रहा है…",
  "PYQVerse — Previous-Year Questions for 65 Indian Exams | GATE · JEE · NEET · UPSC · SSC":
    "PYQVerse — 65 भारतीय परीक्षाओं के पिछले वर्षों के प्रश्न | GATE · JEE · NEET · UPSC · SSC",
  "Practice": "अभ्यास", "Daily challenge": "रोज़ की चुनौती",
  "Mock tests": "मॉक टेस्ट", "Full papers": "पूरे पेपर",
  "Revise": "दोहराएँ", "Question library": "प्रश्न लाइब्रेरी",
  "Create free account": "मुफ़्त खाता बनाएँ",
  "Privacy Policy": "गोपनीयता नीति",
  "Previous-year questions with solutions for 65 Indian exams — GATE, JEE, NEET, UPSC, SSC, Banking, State PSC and more — revised with spaced repetition, not random scrolling.":
    "65 भारतीय परीक्षाओं — GATE, JEE, NEET, UPSC, SSC, बैंकिंग, राज्य PSC और अन्य — के पिछले वर्षों के प्रश्न हल सहित, अंतराल-दोहराव से दोहराए गए, बेतरतीब स्क्रॉलिंग से नहीं।",
  "Free daily revision, daily challenge and mocks. Installs on your phone like an app.":
    "मुफ़्त रोज़ का दोहराव, रोज़ की चुनौती और मॉक टेस्ट। आपके फ़ोन पर ऐप की तरह इंस्टॉल होता है।",
  "Chapter-wise PYQs": "अध्याय अनुसार PYQ",
  "Smart revision": "स्मार्ट दोहराव", "Formula flashcards": "सूत्र फ्लैशकार्ड",
  "Short notes": "संक्षिप्त नोट्स", "Mistakes notebook": "गलतियों की नोटबुक",
  "Study planner": "अध्ययन प्लानर", "Score analysis": "स्कोर विश्लेषण",
  "© 2026 PYQVerse · Made in India, for India's aspirants.":
    "© 2026 PYQVerse · भारत में बना, भारत के अभ्यर्थियों के लिए।",
  "Honest counts from the live bank — no inflated numbers, no fake ratings.":
    "लाइव प्रश्न-बैंक से ईमानदार संख्या — कोई बढ़ा-चढ़ाकर आंकड़े नहीं, कोई फ़र्ज़ी रेटिंग नहीं।",
  "Logged out. See you tomorrow, aspirant.":
    "लॉग आउट हो गए। कल मिलते हैं, अभ्यर्थी।",
  "Install PYQVerse": "PYQVerse इंस्टॉल करें",
  "Install PYQVerse app": "PYQVerse ऐप इंस्टॉल करें",
  "On your home screen like an app, full-screen practice.":
    "होम स्क्रीन पर ऐप की तरह, पूरी स्क्रीन पर अभ्यास।",
  "Install App": "ऐप इंस्टॉल करें", "Dismiss": "बंद करें",
  /* Exam categories (category labels only, not exam names) */
  "Engineering": "इंजीनियरिंग", "Medical": "मेडिकल",
  "Govt Jobs": "सरकारी नौकरियाँ", "Government Jobs": "सरकारी नौकरियाँ",
  "Banking": "बैंकिंग", "Defence": "रक्षा", "Law": "कानून",
  "Teaching": "शिक्षण", "Boards": "बोर्ड", "Police": "पुलिस",
  "Railway": "रेलवे", "State PSC": "राज्य PSC", "Other": "अन्य",
  "All": "सभी", "Coming soon": "जल्द आ रहा है",
  "· Coming soon": "· जल्द आ रहा है", "— coming soon": "— जल्द आ रहा है",
  "Search exams — MPPSC, SSC, Bihar, NEET…": "परीक्षा खोजें — MPPSC, SSC, Bihar, NEET…",
  "Search exams": "परीक्षा खोजें",
  "No exam matches your search.": "आपकी खोज से कोई परीक्षा नहीं मिली।",
  "No exam matches your search": "आपकी खोज से कोई परीक्षा नहीं मिली",
  /* Generic practice card / shared */
  "needs a free account": "के लिए मुफ़्त खाता चाहिए",
  "Your attempts, revision schedule, mistakes and bookmarks are saved to you — so the app remembers what you forget.":
    "आपके प्रयास, दोहराव कार्यक्रम, गलतियाँ और बुकमार्क आपके खाते में सुरक्षित रहते हैं — ताकि ऐप वह याद रखे जो आप भूल जाते हैं।",
  "Just browsing? The": "सिर्फ़ देख रहे हैं?",
  "PYQ library": "PYQ लाइब्रेरी", "is open to guests.": "मेहमानों के लिए खुली है।",
  "Check answer": "उत्तर जाँचें", "Show solution": "हल देखें",
  "+ Notebook": "+ नोटबुक", "Answer:": "उत्तर:",
  "Loading…": "लोड हो रहा है…", "+ New notebook…": "+ नई नोटबुक…",
  "Bookmark": "बुकमार्क", "Your numeric answer": "आपका संख्यात्मक उत्तर",
  "Numeric answer": "संख्यात्मक उत्तर",
  "Notebook name (e.g. Weak Topics, Last Week Revision):":
    "नोटबुक का नाम (जैसे कमज़ोर विषय, अंतिम सप्ताह दोहराव):",
  "Saved to notebook.": "नोटबुक में सुरक्षित हो गया।",
  "Bookmarked — saved for later.": "बुकमार्क हो गया — बाद के लिए सुरक्षित।",
  "Bookmark removed.": "बुकमार्क हटा दिया गया।",
  "Pick an answer first.": "पहले एक उत्तर चुनें।",
  "Correct! With a free account, this question would return for review in 1 day, then 3, then 7 — that's how it sticks.":
    "सही! मुफ़्त खाते के साथ यह प्रश्न 1 दिन बाद, फिर 3, फिर 7 दिन बाद दोहराव के लिए आता — इसी तरह यह याद रहता है।",
  "Not quite — with a free account this would land in your Mistakes notebook and come back tomorrow until you nail it.":
    "पूरी तरह सही नहीं — मुफ़्त खाते के साथ यह आपकी गलतियों की नोटबुक में जाता और कल फिर आता, जब तक आप इसे सही न कर लें।",
  "Not quite — scheduled again for tomorrow and added to your Mistakes notebook.":
    "पूरी तरह सही नहीं — कल के लिए फिर निर्धारित किया गया और आपकी गलतियों की नोटबुक में जोड़ा गया।",
  "Easy": "आसान", "Medium": "मध्यम", "Hard": "कठिन",
  "recent years": "हाल के वर्ष",
  /* Landing */
  "India's exams — GATE · JEE · NEET · UPSC · SSC · Banking · State PSC & more":
    "भारत की परीक्षाएँ — GATE · JEE · NEET · UPSC · SSC · बैंकिंग · राज्य PSC और अन्य",
  "Remember what you study,": "जो पढ़ते हैं, वह याद रखें,",
  "PYQ by PYQ.": "PYQ दर PYQ।",
  "Tell PYQVerse what you studied today. It builds a 5-question revision set from real previous-year questions — easy, medium, hard — and brings each question back right before you'd forget it.":
    "PYQVerse को बताएँ कि आपने आज क्या पढ़ा। यह असली पिछले वर्षों के प्रश्नों से 5 प्रश्नों का दोहराव सेट बनाता है — आसान, मध्यम, कठिन — और हर प्रश्न को ठीक तब वापस लाता है जब आप उसे भूलने वाले होते हैं।",
  "Start revising — free": "दोहराव शुरू करें — मुफ़्त",
  "Browse the library": "लाइब्रेरी देखें",
  "Real PYQs, honest counts": "असली PYQ, ईमानदार संख्या",
  "Solution only after you attempt": "हल केवल प्रयास के बाद",
  "Free daily revision + mock": "मुफ़्त रोज़ का दोहराव + मॉक",
  "Installs on your phone, works offline": "फ़ोन पर इंस्टॉल होता है, ऑफ़लाइन चलता है",
  "PYQVerse daily challenge on a phone": "फ़ोन पर PYQVerse रोज़ की चुनौती",
  "Daily streak": "रोज़ की लड़ी",
  "goal + challenge, every day": "लक्ष्य + चुनौती, हर दिन",
  "reviews return before you forget": "भूलने से पहले दोहराव वापस आता है",
  "PYQVerse in numbers": "संख्याओं में PYQVerse",
  "real PYQs with solutions": "हल सहित असली PYQ",
  "Indian exams covered": "भारतीय परीक्षाएँ शामिल",
  "paper years in the bank": "बैंक में पेपर के वर्ष",
  "main paper years (50+ questions each)": "मुख्य पेपर वर्ष (प्रत्येक में 50+ प्रश्न)",
  "for every aspirant": "हर अभ्यर्थी के लिए",
  "Everything in one place": "सब कुछ एक ही जगह",
  "Built for the full routine, not just practice":
    "पूरी दिनचर्या के लिए बना है, सिर्फ़ अभ्यास के लिए नहीं",
  "Chapter-wise PYQs, daily challenge, mocks, flashcards, short notes and a planner — the whole revision loop, in one free account.":
    "अध्याय अनुसार PYQ, रोज़ की चुनौती, मॉक, फ्लैशकार्ड, संक्षिप्त नोट्स और प्लानर — पूरा दोहराव चक्र, एक मुफ़्त खाते में।",
  "Every subject split into chapters with real counts — practise one chapter at a time and watch progress fill up.":
    "हर विषय असली संख्या के साथ अध्यायों में बँटा है — एक बार में एक अध्याय का अभ्यास करें और प्रगति बढ़ती देखें।",
  "Daily challenge & goal": "रोज़ की चुनौती और लक्ष्य",
  "A fresh 10-question challenge every day, a daily goal you set, and a streak worth protecting.":
    "हर दिन 10 प्रश्नों की नई चुनौती, आपका तय किया रोज़ का लक्ष्य, और बचाने लायक लड़ी।",
  "Mocks + custom tests": "मॉक + कस्टम टेस्ट",
  "Build your own test — chapters, difficulty, count, time — then get subject and chapter-wise score analysis.":
    "अपना टेस्ट बनाएँ — अध्याय, कठिनाई, संख्या, समय — फिर विषय और अध्याय अनुसार स्कोर विश्लेषण पाएँ।",
  "Key formulas for major exams, flip-and-revise style. Mark what you know; the rest keeps coming back.":
    "प्रमुख परीक्षाओं के मुख्य सूत्र, पलटकर दोहराने की शैली में। जो आता है उसे चिह्नित करें; बाकी वापस आता रहेगा।",
  "Topic notes with key points, formulas and common traps — revise a chapter in minutes, print or save offline.":
    "मुख्य बिंदुओं, सूत्रों और आम गलतियों वाले विषय-नोट्स — अध्याय मिनटों में दोहराएँ, प्रिंट करें या ऑफ़लाइन सुरक्षित करें।",
  "Every wrong answer is saved and rescheduled until you fix it. Your weakest questions get the most practice.":
    "हर ग़लत उत्तर सुरक्षित रहता है और ठीक होने तक फिर निर्धारित होता है। आपके सबसे कमज़ोर प्रश्नों को सबसे ज़्यादा अभ्यास मिलता है।",
  "Plan topics day by day with a focus timer, so revision sets always match what you actually studied.":
    "फ़ोकस टाइमर के साथ दिन-दिन विषयों की योजना बनाएँ, ताकि दोहराव सेट हमेशा उसी से मेल खाएँ जो आपने सच में पढ़ा।",
  "Weak chapters, accuracy trend, time per question — from your real attempts, nothing estimated.":
    "कमज़ोर अध्याय, सटीकता का रुझान, प्रति प्रश्न समय — आपके असली प्रयासों से, कुछ भी अनुमानित नहीं।",
  "How it works": "यह कैसे काम करता है",
  "Three steps. Five questions. Every day.": "तीन कदम। पाँच प्रश्न। हर दिन।",
  "Mark today's topic": "आज का विषय चिह्नित करें",
  "Finished Network Theorems in class? One tap tells PYQVerse what you studied.":
    "कक्षा में नेटवर्क प्रमेय ख़त्म हुआ? एक टैप PYQVerse को बताता है कि आपने क्या पढ़ा।",
  "Get 5 PYQs, mixed difficulty": "5 PYQ पाएँ, मिली-जुली कठिनाई",
  "A fresh set from that topic — 2 easy, 2 medium, 1 hard — solution revealed only after you answer.":
    "उसी विषय से नया सेट — 2 आसान, 2 मध्यम, 1 कठिन — हल केवल उत्तर देने के बाद दिखता है।",
  "Reviews return on schedule": "दोहराव समय पर वापस आता है",
  "Correct answers push the next review out (1 → 3 → 7 → 16 days). Misses come back tomorrow and sit in your Mistakes notebook until fixed.":
    "सही उत्तर अगले दोहराव को आगे बढ़ाते हैं (1 → 3 → 7 → 16 दिन)। ग़लतियाँ कल वापस आती हैं और ठीक होने तक आपकी गलतियों की नोटबुक में रहती हैं।",
  "No sign-up needed to try": "आज़माने के लिए साइन अप ज़रूरी नहीं",
  "Attempt first.": "पहले प्रयास करें।", "Solution after.": "हल बाद में।",
  "This is a real question from the live bank — the same rule applies everywhere in PYQVerse. No peeking, no passive reading. You think, you answer, then the solution teaches you.":
    "यह लाइव बैंक का असली प्रश्न है — यही नियम PYQVerse में हर जगह लागू होता है। झाँकना नहीं, निष्क्रिय पढ़ना नहीं। आप सोचते हैं, उत्तर देते हैं, फिर हल आपको सिखाता है।",
  "Try 3 real PYQs — no login": "3 असली PYQ आज़माएँ — लॉग इन नहीं चाहिए",
  "Demo questions": "डेमो प्रश्न", "Next question →": "अगला प्रश्न →",
  "Demo loading…": "डेमो लोड हो रहा है…",
  "Question bank": "प्रश्न बैंक",
  "Honest counts from the live bank — a curated, growing set, not a scraped dump. Search your exam and see exactly how many questions wait for you.":
    "लाइव बैंक से ईमानदार संख्या — चुना हुआ, बढ़ता हुआ संग्रह, कहीं से उठाया ढेर नहीं। अपनी परीक्षा खोजें और देखें कि ठीक कितने प्रश्न आपकी प्रतीक्षा कर रहे हैं।",
  "Search your exam — MPPSC, SSC CGL, Bihar Police, NEET…":
    "अपनी परीक्षा खोजें — MPPSC, SSC CGL, Bihar Police, NEET…",
  "Try a shorter name — MPPSC, SSC, NEET, Banking…":
    "छोटा नाम आज़माएँ — MPPSC, SSC, NEET, Banking…",
  "questions": "प्रश्न", "subjects ·": "विषय ·", "topics": "विषय-वस्तु",
  "Questions": "प्रश्न", "Before you ask": "पूछने से पहले",
  "Are these real previous-year questions?":
    "क्या ये असली पिछले वर्षों के प्रश्न हैं?",
  "Yes — questions come from real exam papers, organised exam-wise, subject-wise and chapter-wise, with the paper year shown on every question. Counts on this page come from the live bank; we do not inflate them.":
    "हाँ — प्रश्न असली परीक्षा पेपरों से आते हैं, परीक्षा, विषय और अध्याय अनुसार व्यवस्थित, हर प्रश्न पर पेपर का वर्ष दिखता है। इस पृष्ठ की संख्या लाइव बैंक से आती है; हम उसे बढ़ाकर नहीं दिखाते।",
  "Why is the solution hidden until I attempt?":
    "प्रयास करने तक हल क्यों छिपा रहता है?",
  "Because reading solutions feels like learning but rarely is. Attempting first forces recall, and your result decides when the question returns — tomorrow if you miss it, later and later as you master it.":
    "क्योंकि हल पढ़ना सीखने जैसा लगता है, पर अक्सर होता नहीं। पहले प्रयास करना याद करने पर मजबूर करता है, और आपका परिणाम तय करता है कि प्रश्न कब वापस आएगा — ग़लत होने पर कल, और महारत बढ़ने पर और देर से।",
  "Which exams are covered?": "कौन-सी परीक्षाएँ शामिल हैं?",
  "Does it work on my phone?": "क्या यह मेरे फ़ोन पर चलता है?",
  "Yes. PYQVerse installs on your home screen like an app, your login stays saved for 30 days, and your progress syncs to your account — start on the phone, continue on a laptop.":
    "हाँ। PYQVerse आपकी होम स्क्रीन पर ऐप की तरह इंस्टॉल होता है, आपका लॉग इन 30 दिन सुरक्षित रहता है, और आपकी प्रगति खाते से जुड़ती है — फ़ोन पर शुरू करें, लैपटॉप पर जारी रखें।",
  "What happens to my data?": "मेरे डेटा का क्या होता है?",
  "Your attempts, bookmarks, mistakes and streak are saved to your account so revision scheduling works across devices. We do not sell your data or show ads. Details are in the":
    "आपके प्रयास, बुकमार्क, गलतियाँ और लड़ी आपके खाते में सुरक्षित रहते हैं ताकि दोहराव कार्यक्रम सभी उपकरणों पर काम करे। हम आपका डेटा नहीं बेचते और विज्ञापन नहीं दिखाते। विवरण इसमें है:",
  "Your next revision set is": "आपका अगला दोहराव सेट",
  "five questions away.": "पाँच प्रश्न दूर है।",
  "Today's topic in, real PYQs out — and they come back right before you'd forget them.":
    "आज का विषय डालें, असली PYQ पाएँ — और वे ठीक तब वापस आते हैं जब आप उन्हें भूलने वाले होते हैं।",
  "Browse": "देखें",
  /* Dashboard */
  "Good morning": "सुप्रभात", "Good afternoon": "नमस्कार",
  "Good evening": "शुभ संध्या", ", aspirant": ", अभ्यर्थी",
  "day streak — keep it alive": "दिन की लड़ी — इसे बनाए रखें",
  "revision questions due now": "दोहराव प्रश्न अभी देय हैं",
  "accuracy over": "सटीकता, कुल", "attempts": "प्रयासों पर",
  "mistakes waiting to be fixed": "गलतियाँ ठीक होने की प्रतीक्षा में",
  "today": "आज", "Daily goal": "रोज़ का लक्ष्य",
  "— smashed it. 🎉": "— पूरा कर लिया। 🎉",
  "of": "में से", "questions attempted today ·": "प्रश्न आज हल किए ·",
  "daily challenge complete ✓": "रोज़ की चुनौती पूरी ✓",
  "View daily": "रोज़ का देखें",
  "Take today's challenge": "आज की चुनौती लें",
  "What did you study today?": "आज आपने क्या पढ़ा?",
  "Mark a topic and today's fresh revision set is built from its PYQs.":
    "विषय चिह्नित करें और आज का नया दोहराव सेट उसके PYQ से बनता है।",
  "Exam": "परीक्षा", "Subject": "विषय", "Topic": "विषय-वस्तु",
  "Mark studied": "पढ़ा हुआ चिह्नित करें",
  "Today's revision": "आज का दोहराव",
  "due + a fresh set from today's topics.":
    "देय + आज के विषयों से नया सेट।",
  "Timed mock": "समयबद्ध मॉक",
  "Unlimited mocks, up to 100 questions.":
    "असीमित मॉक, 100 प्रश्नों तक।",
  "1 mock today, up to 15 questions.":
    "आज 1 मॉक, 15 प्रश्नों तक।",
  "Chapter-wise practice": "अध्याय अनुसार अभ्यास",
  "Pick a chapter, solve its PYQs one by one, track progress.":
    "अध्याय चुनें, उसके PYQ एक-एक करके हल करें, प्रगति देखें।",
  "Five-minute formula revision between study sessions.":
    "पढ़ाई के सत्रों के बीच पाँच मिनट का सूत्र दोहराव।",
  "Your notebooks": "आपकी नोटबुक",
  "Saved questions, organised your way.":
    "सुरक्षित प्रश्न, आपके तरीके से व्यवस्थित।",
  "Marked. Your revision set now includes this topic —":
    "चिह्नित हो गया। आपके दोहराव सेट में अब यह विषय शामिल है —",
  "revise now →": "अभी दोहराएँ →",
  "Topic marked as studied.": "विषय पढ़ा हुआ चिह्नित हो गया।",
  /* Revision */
  "Revision": "दोहराव", "Spaced repetition": "अंतराल-दोहराव",
  "due review(s) ·": "देय दोहराव ·", "fresh question(s).": "नए प्रश्न।",
  "Due reviews are always unlimited": "देय दोहराव हमेशा असीमित हैं",
  "; includes 2 fresh sets a day":
    "; दिन के 2 नए सेट शामिल हैं",
  "Fresh sets used up for today.": "आज के नए सेट समाप्त हो गए।",
  "Due reviews still work — come back tomorrow for a fresh set.":
    "देय दोहराव फिर भी चलता है — नए सेट के लिए कल वापस आएँ।",
  "Nothing due right now": "अभी कुछ देय नहीं है",
  "Mark a topic as studied on your dashboard and a fresh set of 5 PYQs (easy / medium / hard) will be built from it.":
    "अपने डैशबोर्ड पर विषय को पढ़ा हुआ चिह्नित करें और उससे 5 PYQ का नया सेट (आसान / मध्यम / कठिन) बनेगा।",
  "Go to dashboard": "डैशबोर्ड पर जाएँ",
  "Session complete": "सत्र पूरा हुआ",
  "Correct answers push the next review further out (1 → 3 → 7 → 16… days); misses return tomorrow. That's the whole game.":
    "सही उत्तर अगले दोहराव को और आगे बढ़ाते हैं (1 → 3 → 7 → 16… दिन); ग़लतियाँ कल वापस आती हैं। यही पूरा खेल है।",
  "Get another fresh set": "एक और नया सेट लें",
  "Review mistakes": "गलतियाँ देखें", "Dashboard": "डैशबोर्ड",
  "Finish session": "सत्र समाप्त करें",
  "Due review": "देय दोहराव",
  "Fresh · from today's topics": "नया · आज के विषयों से",
  "Fresh set": "नया सेट",
  /* Library */
  "curated questions · solution after you attempt":
    "चुने हुए प्रश्न · प्रयास के बाद हल",
  "PYQ Library": "PYQ लाइब्रेरी",
  "Browsing is free for guests.": "मेहमानों के लिए देखना मुफ़्त है।",
  "Checking an answer saves it to your revision schedule.":
    "उत्तर जाँचने से वह आपके दोहराव कार्यक्रम में सुरक्षित हो जाता है।",
  "Create a free account": "मुफ़्त खाता बनाएँ",
  "to save attempts, bookmarks and mistakes.":
    "प्रयास, बुकमार्क और गलतियाँ सुरक्षित करने के लिए।",
  "Search questions": "प्रश्न खोजें",
  "e.g. entropy, semaphore, pendulum…": "जैसे entropy, semaphore, pendulum…",
  "Year": "वर्ष", "All years": "सभी वर्ष", "Difficulty": "कठिनाई",
  "All levels": "सभी स्तर", "Filter": "छाँटें",
  "question": "प्रश्न", "— showing 20 at a time": "— एक बार में 20 दिखाए जा रहे हैं",
  "All subjects": "सभी विषय",
  "No questions match those filters": "उन छँटाइयों से कोई प्रश्न नहीं मिला",
  "Try clearing the search or picking a different topic — the bank is curated and growing, so some corners are still thin.":
    "खोज साफ़ करके या दूसरा विषय चुनकर देखें — बैंक चुना हुआ और बढ़ता हुआ है, इसलिए कुछ हिस्से अभी छोटे हैं।",
  /* Tests / mock / custom */
  "Exam-hall mode": "परीक्षा-भवन मोड",
  "Mock test": "मॉक टेस्ट", "Custom test builder": "कस्टम टेस्ट निर्माता",
  "Timed tests save every attempt to your revision schedule and mistakes notebook.":
    "समयबद्ध टेस्ट हर प्रयास को आपके दोहराव कार्यक्रम और गलतियों की नोटबुक में सुरक्षित करते हैं।",
  "A timed set drawn across topics — 2 minutes per question.":
    "विषयों में से लिया गया समयबद्ध सेट — प्रति प्रश्न 2 मिनट।",
  "Unlimited mocks, up to 100 questions, full-paper mode.":
    "असीमित मॉक, 100 प्रश्नों तक, पूरे पेपर का मोड — अभी सब मुफ़्त।",
  "1 mock a day, up to 15 questions.":
    "दिन में 1 मॉक, 15 प्रश्नों तक।",
  "Subject (optional)": "विषय (वैकल्पिक)", "Questions": "प्रश्न",
  "Start mock": "मॉक शुरू करें",
  "No questions in that selection yet — try all subjects.":
    "उस चुनाव में अभी कोई प्रश्न नहीं है — सभी विषय आज़माएँ।",
  "answered": "उत्तर दिए", "← Prev": "← पिछला", "Next →": "अगला →",
  "Submit test": "टेस्ट जमा करें", "Time up": "समय समाप्त",
  "Mock complete": "मॉक पूरा हुआ",
  "strong paper. Keep the streak.": "मज़बूत पेपर। लड़ी बनाए रखें।",
  "solid base. The review below is where marks hide.":
    "ठोस आधार। नीचे का पुनरावलोकन ही वह जगह है जहाँ अंक छिपे हैं।",
  "tough paper. Every miss is now scheduled for revision.":
    "कठिन पेपर। हर ग़लती अब दोहराव के लिए निर्धारित है।",
  "Wrong answers joined your revision schedule and":
    "ग़लत उत्तर आपके दोहराव कार्यक्रम और",
  "Revise now": "अभी दोहराएँ", "See stats": "आंकड़े देखें",
  "Review with solutions": "हल सहित पुनरावलोकन",
  "You got this right.": "आपने यह सही किया।",
  "(skipped)": "(छोड़ा गया)", "— see the solution.": "— हल देखें।",
  "total time taken": "कुल लगा समय",
  "average per question": "प्रति प्रश्न औसत",
  "chapter(s) to work on": "अध्याय जिन पर काम करना है",
  "By subject": "विषय अनुसार",
  "By chapter — weakest first": "अध्याय अनुसार — सबसे कमज़ोर पहले",
  "Weakest:": "सबसे कमज़ोर:", "practise this chapter →": "इस अध्याय का अभ्यास करें →",
  "By difficulty": "कठिनाई अनुसार",
  "Your test, your rules — pick chapters, difficulty, question count and time.":
    "आपका टेस्ट, आपके नियम — अध्याय, कठिनाई, प्रश्न संख्या और समय चुनें।",
  "Unlimited custom tests, up to 100 questions.":
    "असीमित कस्टम टेस्ट, 100 प्रश्नों तक — अभी सब मुफ़्त।",
  "2 custom tests a day, up to 15 questions.":
    "दिन में 2 कस्टम टेस्ट, 15 प्रश्नों तक।",
  "Time (minutes)": "समय (मिनट)", "Auto (2 min/Q)": "स्वचालित (2 मिनट/प्रश्न)",
  "Mixed": "मिला-जुला", "Easy only": "केवल आसान",
  "Medium only": "केवल मध्यम", "Hard only": "केवल कठिन",
  "Chapters": "अध्याय",
  "(none selected = all chapters of the subject)":
    "(कोई नहीं चुना = विषय के सभी अध्याय)",
  "Start custom test": "कस्टम टेस्ट शुरू करें",
  "Custom test": "कस्टम टेस्ट",
  /* Chapters / chapter practice */
  "Subject → chapter → practice": "विषय → अध्याय → अभ्यास",
  "Real question counts per chapter": "प्रति अध्याय असली प्रश्न संख्या",
  ", with your progress on each": ", हर एक पर आपकी प्रगति सहित",
  ". Pick a chapter and practise its PYQs one by one — solution after you answer.":
    "। अध्याय चुनें और उसके PYQ एक-एक करके हल करें — उत्तर के बाद हल।",
  "chapters ·": "अध्याय ·", "PYQs": "PYQ", "attempted": "प्रयास किए",
  "easy ·": "आसान ·", "hard": "कठिन",
  "correct so far": "अब तक सही", "Practise": "अभ्यास करें",
  "Chapter practice": "अध्याय अभ्यास",
  "PYQs in this chapter. One at a time, instant solution after you answer.":
    "PYQ इस अध्याय में। एक बार में एक, उत्तर के बाद तुरंत हल।",
  "Attempts feed your revision schedule and stats.":
    "प्रयास आपके दोहराव कार्यक्रम और आंकड़ों को बनाते हैं।",
  "to save progress.": "प्रगति सुरक्षित करने के लिए।",
  "Newest first": "नए पहले", "Shuffle": "फेरबदल करें",
  "All difficulties": "सभी कठिनाइयाँ", "← All chapters": "← सभी अध्याय",
  "No questions at this difficulty": "इस कठिनाई पर कोई प्रश्न नहीं",
  "Try another difficulty level for this chapter.":
    "इस अध्याय के लिए दूसरा कठिनाई स्तर आज़माएँ।",
  "Back to chapters": "अध्यायों पर वापस",
  "Chapter complete": "अध्याय पूरा हुआ",
  "— session done": "— सत्र पूरा",
  "Wrong answers are in your Mistakes notebook and revision schedule.":
    "ग़लत उत्तर आपकी गलतियों की नोटबुक और दोहराव कार्यक्रम में हैं।",
  "Next chapter": "अगला अध्याय", "Finish chapter": "अध्याय समाप्त करें",
  "Skip →": "छोड़ें →",
  /* Daily */
  "Daily Challenge": "रोज़ की चुनौती",
  "A fresh 10-question challenge every day, a goal you set, and a streak to protect.":
    "हर दिन 10 प्रश्नों की नई चुनौती, आपका तय लक्ष्य, और बचाने के लिए लड़ी।",
  "day streak": "दिन की लड़ी", "questions today": "प्रश्न आज",
  "· goal smashed 🎉": "· लक्ष्य पूरा 🎉",
  "today's challenge ·": "आज की चुनौती ·", "correct": "सही",
  "Your daily settings": "आपकी रोज़ की सेटिंग",
  "Daily goal (questions/day)": "रोज़ का लक्ष्य (प्रश्न/दिन)",
  "Target exam (for challenge questions)":
    "लक्ष्य परीक्षा (चुनौती प्रश्नों के लिए)",
  "All exams mixed": "सभी परीक्षाएँ मिली-जुली", "Save": "सुरक्षित करें",
  "Changing the target exam applies from tomorrow's challenge.":
    "लक्ष्य परीक्षा बदलना कल की चुनौती से लागू होता है।",
  "Today's 10 questions": "आज के 10 प्रश्न",
  "Challenge complete for today": "आज की चुनौती पूरी हुई",
  "Come back tomorrow for a fresh set. Meanwhile, your":
    "नए सेट के लिए कल वापस आएँ। इस बीच, आपकी",
  "revision queue": "दोहराव कतार", "and": "और", "chapters": "अध्याय",
  "are waiting.": "प्रतीक्षा कर रहे हैं।",
  "to go. Answer each one — solutions appear instantly, and every attempt counts toward your daily goal.":
    "बचे हैं। हर एक का उत्तर दें — हल तुरंत दिखता है, और हर प्रयास आपके रोज़ के लक्ष्य में गिना जाता है।",
  "Daily settings saved.": "रोज़ की सेटिंग सुरक्षित हो गई।",
  "Finish challenge": "चुनौती समाप्त करें",
  /* Notebooks / bookmarks */
  "Save questions into your own notebooks — Weak Topics, Last Week Revision, anything.":
    "प्रश्न अपनी नोटबुक में सुरक्षित करें — कमज़ोर विषय, अंतिम सप्ताह दोहराव, कुछ भी।",
  "Your saved questions, organised": "आपके सुरक्षित प्रश्न, व्यवस्थित",
  "New notebook": "नई नोटबुक",
  "e.g. Weak Topics, Formula-heavy, Last Week Revision":
    "जैसे कमज़ोर विषय, सूत्र-प्रधान, अंतिम सप्ताह दोहराव",
  "Create notebook": "नोटबुक बनाएँ",
  "No notebooks yet": "अभी कोई नोटबुक नहीं",
  "Create one above, then use the + Notebook button on any question to save it there.":
    "ऊपर एक बनाएँ, फिर किसी भी प्रश्न पर + नोटबुक बटन से उसे वहाँ सुरक्षित करें।",
  "question(s)": "प्रश्न", "Open": "खोलें", "Rename": "नाम बदलें",
  "Delete": "हटाएँ",
  "Everything you starred, across notebooks.":
    "जो कुछ आपने तारा लगाया, सभी नोटबुक में।",
  "Nothing bookmarked yet": "अभी कुछ बुकमार्क नहीं हुआ",
  "Tap the ☆ on any question and it will wait for you here.":
    "किसी भी प्रश्न पर ☆ दबाएँ और वह यहाँ आपकी प्रतीक्षा करेगा।",
  "Browse questions": "प्रश्न देखें",
  "Give the notebook a name first.": "पहले नोटबुक को नाम दें।",
  "Notebook created.": "नोटबुक बन गई।",
  "New notebook name:": "नोटबुक का नया नाम:",
  "Delete this notebook? The questions stay in your bookmarks.":
    "यह नोटबुक हटाएँ? प्रश्न आपके बुकमार्क में रहेंगे।",
  "Notebook deleted.": "नोटबुक हट गई।", "Notebook": "नोटबुक",
  "← All notebooks": "← सभी नोटबुक",
  "This notebook is empty": "यह नोटबुक खाली है",
  "Use the + Notebook button on any question in the library, chapters or revision to add it here.":
    "यहाँ जोड़ने के लिए लाइब्रेरी, अध्याय या दोहराव में किसी भी प्रश्न पर + नोटबुक बटन का उपयोग करें।",
  "Remove from notebook": "नोटबुक से हटाएँ",
  "Removed from notebook.": "नोटबुक से हटा दिया गया।",
  "Saved for later": "बाद के लिए सुरक्षित",
  "saved question(s).": "सुरक्षित प्रश्न।",
  "Tap the ☆ on any question in the library or revision and it will wait for you here.":
    "लाइब्रेरी या दोहराव में किसी भी प्रश्न पर ☆ दबाएँ और वह यहाँ आपकी प्रतीक्षा करेगा।",
  /* Flashcards */
  "Formula Flashcards": "सूत्र फ्लैशकार्ड",
  "Flip · recall · mark": "पलटें · याद करें · चिह्नित करें",
  "topic flashcards in the bank ·": "विषय फ्लैशकार्ड बैंक में ·",
  "in this deck": "इस डेक में", "marked known": "ज्ञात चिह्नित",
  "Read the front, recall the formula, flip to check.":
    "सामने का भाग पढ़ें, सूत्र याद करें, जाँचने के लिए पलटें।",
  "cards in this deck.": "कार्ड इस डेक में।",
  "to unlock every flashcard.": "हर फ्लैशकार्ड खोलने के लिए।",
  "All exams": "सभी परीक्षाएँ", "Card": "कार्ड",
  "✓ known": "✓ ज्ञात", "still learning": "अभी सीख रहे हैं",
  "Flashcard, activate to flip": "फ्लैशकार्ड, पलटने के लिए सक्रिय करें",
  "Tap to flip": "पलटने के लिए दबाएँ",
  "Tap to flip back": "वापस पलटने के लिए दबाएँ",
  "Shuffle deck": "डेक फेरबदल करें", "✓ I know this": "✓ मुझे यह आता है",
  "Still learning": "अभी सीख रहे हैं",
  "Know": "आता है", "Don't know": "नहीं आता", "known": "ज्ञात",
  "Deck progress": "डेक की प्रगति",
  "Previous card": "पिछला कार्ड", "Next card": "अगला कार्ड",
  "Filter by exam": "परीक्षा के अनुसार छाँटें",
  "Filter by subject": "विषय के अनुसार छाँटें",
  "Space to flip · arrow keys to move":
    "पलटने के लिए स्पेस दबाएँ · आगे-पीछे जाने के लिए तीर कुंजियाँ दबाएँ",
  "Swipe or tap the card": "कार्ड खिसकाएँ या दबाएँ",
  "to track which formulas you know.":
    "यह जानने के लिए कि आपको कौन-से सूत्र आते हैं।",
  "No cards in this deck yet": "इस डेक में अभी कोई कार्ड नहीं",
  "Try another exam or subject — decks grow with the question bank.":
    "दूसरी परीक्षा या विषय आज़माएँ — डेक प्रश्न बैंक के साथ बढ़ते हैं।",
  "Deck shuffled.": "डेक फेरबदल हो गया।",
  /* Mistakes / weak topic */
  "improvement tracking starts after a few more attempts":
    "कुछ और प्रयासों के बाद सुधार-ट्रैकिंग शुरू होगी",
  "Weekly accuracy, last 8 weeks": "साप्ताहिक सटीकता, पिछले 8 सप्ताह",
  "correct ·": "सही ·", "wrong ·": "ग़लत ·",
  "accuracy": "सटीकता", "Notes & flashcards": "नोट्स और फ्लैशकार्ड",
  "Practice this topic": "इस विषय का अभ्यास करें",
  "Mistake Analysis": "गलती विश्लेषण",
  "Where the mistakes are — fix exactly that":
    "गलतियाँ कहाँ हो रही हैं — ठीक वही सुधारें",
  "Every attempt is tracked exam → chapter → topic. A topic is called weak only after":
    "हर प्रयास परीक्षा → अध्याय → विषय के अनुसार दर्ज होता है। विषय को कमज़ोर तभी कहा जाता है जब",
  "+ attempts with accuracy below": "+ प्रयासों में सटीकता इससे नीचे हो:",
  "% — we do not call a topic weak for one or two mistakes.":
    "% — एक-दो गलती पर हम विषय को कमज़ोर नहीं कहते।",
  "total attempts": "कुल प्रयास", "overall accuracy": "कुल सटीकता",
  "weak topics to fix": "सुधारने के लिए कमज़ोर विषय",
  "open mistakes": "खुली गलतियाँ",
  "No attempts yet": "अभी कोई प्रयास नहीं",
  "Attempt some PYQs and this page will show exactly which chapter and topic is costing you marks — with notes, flashcards and improvement tracking for each weak topic.":
    "कुछ PYQ हल करें और यह पृष्ठ ठीक दिखाएगा कि कौन-सा अध्याय और विषय आपके अंक काट रहा है — हर कमज़ोर विषय के लिए नोट्स, फ्लैशकार्ड और सुधार-ट्रैकिंग सहित।",
  "Open the library": "लाइब्रेरी खोलें",
  "Weakest topics — fix these first": "सबसे कमज़ोर विषय — पहले इन्हें सुधारें",
  "No weak topic right now — every topic with":
    "अभी कोई कमज़ोर विषय नहीं — हर विषय जिसमें",
  "+ attempts is at": "+ प्रयास हैं, वह इस पर या इससे ऊपर है:",
  "% or above. Keep practising new chapters to find the next gap.":
    "%। अगली कमी खोजने के लिए नए अध्यायों का अभ्यास जारी रखें।",
  "Improvement tracking — how much has changed":
    "सुधार-ट्रैकिंग — कितना बदलाव आया",
  "last 7 days vs before": "पिछले 7 दिन बनाम पहले",
  "recent attempts vs earlier attempts": "हाल के प्रयास बनाम पहले के प्रयास",
  "Exam → chapter → topic breakdown": "परीक्षा → अध्याय → विषय विवरण",
  "% accuracy": "% सटीकता", "weak": "कमज़ोर",
  "question(s) whose latest attempt was wrong. Answer one correctly here and it graduates out of this notebook.":
    "प्रश्न जिनका नवीनतम प्रयास ग़लत था। यहाँ एक को सही करें और वह इस नोटबुक से बाहर हो जाएगा।",
  "mistakes.": "गलतियाँ।",
  "Notebook is empty — nice.": "नोटबुक खाली है — बढ़िया।",
  "No open mistakes. Attempt more PYQs to keep the analysis honest.":
    "कोई खुली गलती नहीं। विश्लेषण ईमानदार रखने के लिए और PYQ हल करें।",
  "Weak topic repair": "कमज़ोर विषय सुधार",
  "Weak topic": "कमज़ोर विषय", "← Mistake Analysis": "← गलती विश्लेषण",
  "your accuracy here": "यहाँ आपकी सटीकता", "wrong": "ग़लत",
  "Improvement tracking": "सुधार-ट्रैकिंग",
  "Only": "केवल",
  "questions. The solution appears only after you attempt.":
    "प्रश्न। हल केवल प्रयास के बाद दिखता है।",
  "this topic": "यह विषय", "chapter level": "अध्याय स्तर",
  "Formulas": "सूत्र", "Common traps": "आम गलतियाँ",
  "No ready-made short notes for this topic yet — use the revision card below, built from your own attempted questions.":
    "इस विषय के लिए अभी तैयार संक्षिप्त नोट्स नहीं हैं — नीचे का दोहराव कार्ड उपयोग करें, जो आपके अपने हल किए प्रश्नों से बना है।",
  "No ready-made deck for this topic, so these cards are built from solutions of questions you already attempted here.":
    "इस विषय के लिए तैयार डेक नहीं है, इसलिए ये कार्ड उन प्रश्नों के हल से बने हैं जो आप यहाँ पहले हल कर चुके हैं।",
  "Revision card — from your attempts": "दोहराव कार्ड — आपके प्रयासों से",
  "No questions in this topic": "इस विषय में कोई प्रश्न नहीं",
  "The bank has no questions for this topic yet.":
    "बैंक में इस विषय के लिए अभी कोई प्रश्न नहीं है।",
  "Back to analysis": "विश्लेषण पर वापस",
  /* Leaderboard */
  "Real users, real points — no fake names":
    "असली उपयोगकर्ता, असली अंक — कोई फ़र्ज़ी नाम नहीं",
  "Only users who joined themselves are shown, with their chosen display name.":
    "केवल वही उपयोगकर्ता दिखते हैं जिन्होंने स्वयं जुड़कर अपना चुना प्रदर्शन नाम दिया है।",
  "Overall practice": "कुल अभ्यास",
  "Today's daily challenge": "आज की रोज़ की चुनौती",
  "You are": "आप हैं", "as": "के रूप में", "with": "के साथ",
  "points": "अंक", "correct,": "सही,",
  "Be the first on the leaderboard": "लीडरबोर्ड पर पहले बनें",
  "Nobody has scored in today's daily challenge yet. Join below, take today's challenge, and your real points will appear here.":
    "आज की रोज़ की चुनौती में अभी किसी ने अंक नहीं बनाए। नीचे जुड़ें, आज की चुनौती लें, और आपके असली अंक यहाँ दिखेंगे।",
  "No one has joined yet. Join below with a display name and your real practice points will rank you here.":
    "अभी कोई नहीं जुड़ा है। प्रदर्शन नाम के साथ नीचे जुड़ें और आपके असली अभ्यास अंक आपको यहाँ स्थान देंगे।",
  "Rank": "स्थान", "Student": "विद्यार्थी", "Points": "अंक",
  "Correct": "सही", "Accuracy": "सटीकता",
  "student(s) ranked ·": "विद्यार्थी स्थान पर ·",
  "joined the leaderboard.": "लीडरबोर्ड से जुड़े।",
  "Your leaderboard name": "आपका लीडरबोर्ड नाम",
  "Join the leaderboard": "लीडरबोर्ड से जुड़ें",
  "Your privacy is in your hands: only this display name is shown, never your email. You can leave at any time.":
    "आपकी गोपनीयता आपके हाथ में है: केवल यह प्रदर्शन नाम दिखेगा, ईमेल कभी नहीं। आप कभी भी छोड़ सकते हैं।",
  "Display name": "प्रदर्शन नाम", "e.g. AspirantAkarsh": "जैसे AspirantAkarsh",
  "Update name": "नाम बदलें", "Join leaderboard": "लीडरबोर्ड से जुड़ें",
  "Leave leaderboard": "लीडरबोर्ड छोड़ें",
  "to join the leaderboard with your own display name.":
    "अपने प्रदर्शन नाम के साथ लीडरबोर्ड से जुड़ने के लिए।",
  "Left the leaderboard. Your practice data stays private.":
    "लीडरबोर्ड छोड़ दिया। आपका अभ्यास डेटा निजी रहता है।",
  /* Stats */
  "Your stats": "आपके आंकड़े", "Your Stats": "आपके आंकड़े",
  "From your real attempts — nothing estimated":
    "आपके असली प्रयासों से — कुछ भी अनुमानित नहीं",
  "due now": "अभी देय", "bookmarked": "बुकमार्क किए",
  "Last 7 days": "पिछले 7 दिन",
  "Attempts per day. Consistency beats weekend marathons — revision only works if you show up.":
    "प्रति दिन प्रयास। नियमितता सप्ताहांत की मैराथन से बेहतर है — दोहराव तभी काम करता है जब आप आते हैं।",
  "Accuracy by subject": "विषय अनुसार सटीकता",
  "Your per-subject breakdown appears here after your first revision set or mock — it shows exactly which subject is costing you marks.":
    "आपका विषय अनुसार विवरण पहले दोहराव सेट या मॉक के बाद यहाँ दिखेगा — यह ठीक दिखाता है कि कौन-सा विषय आपके अंक काट रहा है।",
  "Start today's revision": "आज का दोहराव शुरू करें",
  "Weak chapters — fix these first": "कमज़ोर अध्याय — पहले इन्हें सुधारें",
  "practise →": "अभ्यास करें →",
  "Weak-chapter ranking and average time per question appear here once you have attempted a few tests.":
    "कुछ टेस्ट हल करने के बाद कमज़ोर-अध्याय क्रम और प्रति प्रश्न औसत समय यहाँ दिखेगा।",
  "Recent tests": "हाल के टेस्ट",
  "Average time per question across tests:":
    "टेस्टों में प्रति प्रश्न औसत समय:",
  "Today's usage": "आज का उपयोग",
  "Fresh revision sets used today:": "आज उपयोग किए नए दोहराव सेट:",
  "· Mocks used today:": "· आज उपयोग किए मॉक:",
  "· Topics studied so far:": "· अब तक पढ़े विषय:",
  /* Auth: login / signup / OTP / forgot / reset */
  "Sign up": "साइन अप करें", "Sign in": "साइन इन करें", "Sign in / Login": "साइन इन / लॉग इन",
  "Welcome back": "वापसी पर स्वागत है",
  "Enter your email and password to log in directly.":
    "सीधे लॉग इन करने के लिए अपना ईमेल और पासवर्ड डालें।",
  "Email": "ईमेल", "Password": "पासवर्ड", "Show": "दिखाएँ",
  "Hide": "छिपाएँ", "Show password": "पासवर्ड दिखाएँ",
  "Forgot password?": "पासवर्ड भूल गए?", "New here?": "यहाँ नए हैं?",
  "Create an account": "खाता बनाएँ",
  "Enter your email and password.": "अपना ईमेल और पासवर्ड डालें।",
  "Logging in…": "लॉग इन हो रहा है…",
  "Create your free account": "अपना मुफ़्त खाता बनाएँ",
  "Enter your name and email, verify your email, set a password — that is it, your account is ready. Everything happens on this screen.":
    "अपना नाम और ईमेल डालें, ईमेल सत्यापित करें, पासवर्ड तय करें — बस, आपका खाता तैयार है। सब कुछ इसी स्क्रीन पर होता है।",
  "Your name": "आपका नाम", "e.g. Akarsh Pandey": "जैसे Akarsh Pandey",
  "Verify": "सत्यापित करें", "✓ Email verified": "✓ ईमेल सत्यापित",
  "✓ Verified": "✓ सत्यापित",
  "6-digit OTP sent to your email": "आपके ईमेल पर भेजा गया 6-अंकों का OTP",
  "Verify OTP": "OTP सत्यापित करें",
  "The OTP has been sent to your email (check your spam folder too). It is valid for 10 minutes.":
    "OTP आपके ईमेल पर भेजा गया है (स्पैम फ़ोल्डर भी देखें)। यह 10 मिनट तक मान्य है।",
  "Resend": "फिर भेजें", "Confirm password": "पासवर्ड की पुष्टि करें",
  "Solve the captcha": "कैप्चा हल करें", "Answer": "उत्तर",
  "New captcha": "नया कैप्चा", "↻ New": "↻ नया",
  "Create account": "खाता बनाएँ",
  "Already have an account?": "पहले से खाता है?",
  "✓ Passwords match": "✓ पासवर्ड मेल खाते हैं",
  "✗ Passwords do not match": "✗ पासवर्ड मेल नहीं खाते",
  "Captcha could not be loaded": "कैप्चा लोड नहीं हो सका",
  "Enter your name first.": "पहले अपना नाम डालें।",
  "Sending OTP…": "OTP भेजा जा रहा है…",
  "Dev mode:": "डेव मोड:",
  "email service is not set up, the OTP is":
    "ईमेल सेवा सेट नहीं है, OTP है",
  "OTP sent to your email.": "OTP आपके ईमेल पर भेज दिया गया।",
  "Checking…": "जाँचा जा रहा है…",
  "Email verified ✓": "ईमेल सत्यापित ✓",
  "Creating your account…": "आपका खाता बनाया जा रहा है…",
  "Account created — now log in": "खाता बन गया — अब लॉग इन करें",
  "Enter the OTP": "OTP डालें",
  "We have sent a 6-digit OTP to": "हमने 6-अंकों का OTP भेजा है",
  ". Open your email (check your spam folder too) and enter the code here. The code is valid for 10 minutes.":
    "पर। अपना ईमेल खोलें (स्पैम फ़ोल्डर भी देखें) और कोड यहाँ डालें। कोड 10 मिनट तक मान्य है।",
  "6-digit OTP": "6-अंकों का OTP",
  "Did not get the OTP?": "OTP नहीं मिला?",
  "Change email": "ईमेल बदलें",
  "A new OTP has been sent.": "नया OTP भेज दिया गया है।",
  "Enter the 6-digit OTP.": "6-अंकों का OTP डालें।",
  "Email verified. Welcome back!": "ईमेल सत्यापित। वापसी पर स्वागत है!",
  "or with email": "या ईमेल से",
  "Signed in with Google. Welcome!": "Google से साइन इन हुआ। स्वागत है!",
  "Forgot your password?": "अपना पासवर्ड भूल गए?",
  "Enter your account email and we'll send a reset link (valid 1 hour).":
    "अपने खाते का ईमेल डालें और हम रीसेट लिंक भेजेंगे (1 घंटे तक मान्य)।",
  "Send reset link": "रीसेट लिंक भेजें",
  "Remembered it?": "याद आ गया?",
  "Enter a valid email address first.": "पहले मान्य ईमेल पता डालें।",
  "Open reset link (dev)": "रीसेट लिंक खोलें (डेव)",
  "Send again": "फिर भेजें",
  "Set a new password": "नया पासवर्ड तय करें",
  "Choose a password of 8+ characters.": "8+ अक्षरों का पासवर्ड चुनें।",
  "New password": "नया पासवर्ड", "Reset password": "पासवर्ड रीसेट करें",
  "Request a new link": "नया लिंक माँगें",
  "Password changed — now log in with your new password.":
    "पासवर्ड बदल गया — अब नए पासवर्ड से लॉग इन करें।",
  /* Notes */
  "Revise in minutes": "मिनटों में दोहराएँ",
  "of": "में से",
  "topic notes — key points, formulas and common traps. Print or save any note for offline revision.":
    "विषय नोट्स — मुख्य बिंदु, सूत्र और आम गलतियाँ। किसी भी नोट को प्रिंट करें या ऑफ़लाइन दोहराव के लिए सुरक्षित करें।",
  "matching notes.": "मेल खाते नोट्स।",
  "to unlock every short note.": "हर संक्षिप्त नोट खोलने के लिए।",
  "Search topics": "विषय खोजें",
  "e.g. thermodynamics, polity…": "जैसे thermodynamics, polity…",
  "Search": "खोजें", "Print / save PDF": "प्रिंट / PDF सुरक्षित करें",
  "No notes match": "कोई नोट नहीं मिला",
  "Try another exam or search.": "दूसरी परीक्षा या खोज आज़माएँ।",
  "PYQVerse note": "PYQVerse नोट",
  /* Papers / weightage */
  "Previous-Year Papers": "पिछले वर्षों के पेपर",
  "Paper mode runs a full year paper under exam timing and saves your analysis.":
    "पेपर मोड पूरे वर्ष का पेपर परीक्षा समय में चलाता है और आपका विश्लेषण सुरक्षित करता है।",
  "Full paper, real timing": "पूरा पेपर, असली समय",
  "Pick an exam and year — every question from that paper in our bank, 2 minutes per question, solutions only after you submit.":
    "परीक्षा और वर्ष चुनें — हमारे बैंक में उस पेपर का हर प्रश्न, प्रति प्रश्न 2 मिनट, हल केवल जमा करने के बाद।",
  "The complete paper, start to finish.": "पूरा पेपर, शुरू से अंत तक।",
  "First 15 questions of the paper.": "पेपर के पहले 15 प्रश्न।",
  "Start paper": "पेपर शुरू करें", "Paper": "पेपर",
  "Topic weightage — where questions come from":
    "विषय भार — प्रश्न कहाँ से आते हैं",
  "Real counts from": "असली संख्या, कुल",
  "questions in our bank": "प्रश्नों में से, हमारे बैंक में",
  "Bigger share = revise first.": "बड़ा हिस्सा = पहले दोहराएँ।",
  /* Planner */
  "Study Planner": "अध्ययन प्लानर",
  "Plan your days and focus with the built-in Pomodoro timer.":
    "अपने दिन की योजना बनाएँ और अंतर्निहित Pomodoro टाइमर से ध्यान केंद्रित करें।",
  "Plan · focus · finish": "योजना · ध्यान · समाप्ति",
  "Add a task": "कार्य जोड़ें",
  "What will you study?": "आप क्या पढ़ेंगे?",
  "e.g. GATE-EC Networks 20 PYQs": "जैसे GATE-EC Networks 20 PYQ",
  "Date": "तारीख़", "Add task": "कार्य जोड़ें",
  "No tasks yet — add your first study block above.":
    "अभी कोई कार्य नहीं — ऊपर अपना पहला अध्ययन खंड जोड़ें।",
  "Pomodoro focus timer": "Pomodoro फ़ोकस टाइमर",
  "25 minutes focus, then a 5 minute break. Phone away, one topic only.":
    "25 मिनट ध्यान, फिर 5 मिनट का विराम। फ़ोन दूर, केवल एक विषय।",
  "Pause": "रोकें", "Start focus": "ध्यान शुरू करें",
  "Reset": "रीसेट करें", "5-min break": "5 मिनट का विराम",
  "Focus block done — take your break.":
    "ध्यान खंड पूरा — अपना विराम लें।",
  /* Router / misc */
  "A test is in progress. Leave and lose your answers? (The daily test count is already used.)":
    "टेस्ट चल रहा है। छोड़कर अपने उत्तर खो दें? (रोज़ की टेस्ट संख्या पहले ही उपयोग हो चुकी है।)",
  "Page not found": "पृष्ठ नहीं मिला",
  "That link doesn't exist in PYQVerse. Check the address or head home.":
    "वह लिंक PYQVerse में मौजूद नहीं है। पता जाँचें या होम पर जाएँ।",
  "Something went wrong": "कुछ ग़लत हो गया",
  "Bookmarks": "बुकमार्क", "Short Notes": "संक्षिप्त नोट्स",
  "Question": "प्रश्न", "Challenge question": "चुनौती प्रश्न",
  "Show all": "सभी दिखाएँ", "Showing": "दिखाया जा रहा है",
  "Showing the latest": "नवीनतम दिखाए जा रहे हैं",
  "notes": "नोट्स", "day streak ·": "दिन की लड़ी ·",
  "open mistakes ·": "खुली गलतियाँ ·",
  "exams, one account": "परीक्षाएँ, एक खाता",
  "Your account is created": "आपका खाता बन गया",
  "A notification has been sent to your email.":
    "आपके ईमेल पर सूचना भेज दी गई है।",
  "Now log in with your email and password.":
    "अब अपने ईमेल और पासवर्ड से लॉग इन करें।",
  "Your answer:": "आपका उत्तर:",
  "— imagine this daily, scheduled by memory science.":
    "— सोचिए यह रोज़, स्मृति-विज्ञान से निर्धारित।",
  /* Common server-style messages, if returned verbatim */
  "Invalid email or password": "अमान्य ईमेल या पासवर्ड",
  "Invalid email or password.": "अमान्य ईमेल या पासवर्ड।",
  "Account already exists": "खाता पहले से मौजूद है",
  "Forgot password / Reset password": "पासवर्ड भूल गए / पासवर्ड रीसेट करें",
  "Incorrect OTP": "ग़लत OTP", "Invalid OTP": "अमान्य OTP",
  "OTP expired": "OTP समाप्त हो गया",
  "Password must be at least 8 characters":
    "पासवर्ड कम से कम 8 अक्षरों का होना चाहिए",
  "Please log in first": "कृपया पहले लॉग इन करें",
  "Too many attempts. Please try again later.":
    "बहुत अधिक प्रयास। कृपया बाद में फिर आज़माएँ।",
};

/* Anchored patterns for UI sentences that carry numbers or a name.
   They only match whole UI phrases, never question/note content. */
const I18N_PATTERNS = [
  [/^Plus ([\d,]+) older questions from (\d{4})–(\d{4}) papers\.$/,
    "साथ में $2–$3 के पेपरों से $1 पुराने प्रश्न भी हैं।"],
  [/^Question (\d+) of (\d+) · (.+)$/, (m) =>
    "प्रश्न " + m[1] + " / " + m[2] + " · " + (I18N_HI[m[3]] || m[3])],
  [/^Question (\d+) of (\d+)$/, "प्रश्न $1 / $2"],
  [/^Question (\d+) of (\d+) · attempted before \((correct|wrong)\)$/,
    (m) => "प्रश्न " + m[1] + " / " + m[2] + " · पहले प्रयास किया (" +
      (m[3] === "correct" ? "सही" : "ग़लत") + ")"],
  [/^Challenge question (\d+) of (\d+)$/, "चुनौती प्रश्न $1 / $2"],
  [/^Card (\d+) of (\d+) · (.+)$/, (m) =>
    "कार्ड " + m[1] + " / " + m[2] + " · " +
    m[3].replace("✓ known", "✓ ज्ञात")
      .replace("still learning", "अभी सीख रहे हैं")],
  [/^Demo score: (\d+)\/(\d+) correct$/,
    "डेमो स्कोर: $1/$2 सही"],
  [/^Demo score: (\d+)\/(\d+) correct — imagine this daily, scheduled by memory science\.$/,
    "डेमो स्कोर: $1/$2 सही — सोचिए यह रोज़, स्मृति-विज्ञान से निर्धारित।"],
  [/^Load more \((\d+) left\)$/, "और लोड करें ($1 बचे)"],
  [/^Correct! Next review in (\d+) day\(s\) — on (.+)\.$/,
    "सही! अगला दोहराव $1 दिन में — $2 को।"],
  [/^Welcome back, (.+)!$/, "वापसी पर स्वागत है, $1!"],
  [/^Your account is created(?:, (.+))?! (A notification has been sent to your email\. )?Now log in with your email and password\.$/,
    (m) => "आपका खाता बन गया" + (m[1] ? ", " + m[1] : "") + "! " +
      (m[2] ? "आपके ईमेल पर सूचना भेज दी गई है। " : "") +
      "अब अपने ईमेल और पासवर्ड से लॉग इन करें।"],
  [/^Leaderboard joined as (.+)$/, "लीडरबोर्ड से $1 के रूप में जुड़े"],
  [/^Dev mode OTP: (.+)$/, "डेव मोड OTP: $1"],
  [/^First (\d+) of (\d+) questions\.$/,
    "$2 प्रश्नों में से पहले $1।"],
  [/^(\d+) question\(s\) unanswered\. Submit anyway\?$/,
    "$1 प्रश्न अनुत्तरित हैं। फिर भी जमा करें?"],
  [/^Week of (.+): (\d+)\/(\d+) correct$/,
    "$1 का सप्ताह: $2/$3 सही"],
  [/^(.+): (\d+) attempts, (\d+) correct$/,
    "$1: $2 प्रयास, $3 सही"],
  [/^Custom test · (.+?) · (\d+) chapter\(s\)$/,
    "कस्टम टेस्ट · $1 · $2 अध्याय"],
  [/^Custom test · (.+)$/, "कस्टम टेस्ट · $1"],
  [/^(.+) (\d{4}) paper$/, "$1 $2 पेपर"],
  [/^(.+) — coming soon$/, "$1 — जल्द आ रहा है"],
  [/^(\d+) exams, one account$/, "$1 परीक्षाएँ, एक खाता"],
  [/^(\d+) Indian exams — GATE, JEE, NEET, UPSC, SSC, Banking, Railway, State PSC, Police, Teaching and more\. Search the question bank above to see your exam's exact count\.$/,
    "$1 भारतीय परीक्षाएँ — GATE, JEE, NEET, UPSC, SSC, बैंकिंग, रेलवे, राज्य PSC, पुलिस, शिक्षण और अन्य। अपनी परीक्षा की ठीक संख्या देखने के लिए ऊपर प्रश्न बैंक खोजें।"],
  [/^Browse ([\d,]+) questions$/, "$1 प्रश्न देखें"],
  [/^· (\d+) subjects · (\d+) topics$/, "· $1 विषय · $2 विषय-वस्तु"],
  [/^([\d,]+) curated questions · solution after you attempt$/,
    "$1 चुने हुए प्रश्न · प्रयास के बाद हल"],
  [/^(\d+) question(s)? — showing 20 at a time$/,
    "$1 प्रश्न — एक बार में 20 दिखाए जा रहे हैं"],
  [/^(\d+) due \+ a fresh set from today's topics\.$/,
    "$1 देय + आज के विषयों से नया सेट।"],
  [/^(\d+) of (\d+) questions attempted today · (.+)$/, (m) =>
    "आज " + m[2] + " में से " + m[1] + " प्रश्न हल किए · " +
    (I18N_HI[m[3]] || m[3].replace(/^daily challenge: (\d+)\/(\d+) done$/,
      "रोज़ की चुनौती: $1/$2 पूरे"))],
  [/^accuracy over (\d+) attempts$/, "$1 प्रयासों पर सटीकता"],
  [/^(\d+) due review\(s\) · (\d+) fresh question\(s\)\. Due reviews are always unlimited(; includes 2 fresh sets a day)?\.$/,
    (m) => m[1] + " देय दोहराव · " + m[2] + " नए प्रश्न। देय दोहराव हमेशा असीमित हैं" +
      (m[3] ? "; दिन के 2 नए सेट शामिल हैं" : "") + "।"],
  [/^· (\d+)\/(\d+) answered$/, "· $1/$2 उत्तर दिए"],
  [/^(\d+) chapters · (\d+) PYQs(?: · (\d+) attempted)?$/,
    (m) => m[1] + " अध्याय · " + m[2] + " PYQ" +
      (m[3] ? " · " + m[3] + " प्रयास किए" : "")],
  [/^(\d+) PYQs? · (\d+) easy · (\d+) hard(?: · (\d+)\/(\d+) correct so far)?$/,
    (m) => m[1] + " PYQ · " + m[2] + " आसान · " + m[3] + " कठिन" +
      (m[4] ? " · अब तक " + m[4] + "/" + m[5] + " सही" : "")],
  [/^(\d+) PYQs in this chapter\. One at a time, instant solution after you answer\.$/,
    "इस अध्याय में $1 PYQ। एक बार में एक, उत्तर के बाद तुरंत हल।"],
  [/^questions today · goal smashed 🎉$/, "प्रश्न आज · लक्ष्य पूरा 🎉"],
  [/^today's challenge · (\d+) correct$/, "आज की चुनौती · $1 सही"],
  [/^(\d+) to go\. Answer each one — solutions appear instantly, and every attempt counts toward your daily goal\.$/,
    "$1 बचे हैं। हर एक का उत्तर दें — हल तुरंत दिखता है, और हर प्रयास आपके रोज़ के लक्ष्य में गिना जाता है।"],
  [/^(\d+) question\(s\)$/, "$1 प्रश्न"],
  [/^All bookmarks \((\d+)\)$/, "सभी बुकमार्क ($1)"],
  [/^(\d+) question\(s\)\.$/, "$1 प्रश्न।"],
  [/^(\d+) topic flashcards in the bank · (\d+) in this deck(?: · (\d+) marked known)?\. Read the front, recall the formula, flip to check\.$/,
    (m) => "बैंक में " + m[1] + " विषय फ्लैशकार्ड · इस डेक में " + m[2] +
      (m[3] ? " · " + m[3] + " ज्ञात चिह्नित" : "") +
      "। सामने का भाग पढ़ें, सूत्र याद करें, जाँचने के लिए पलटें।"],
  [/^Showing (\d+) of (\d+) cards in this deck\.$/,
    "इस डेक के $2 कार्डों में से $1 दिखाए जा रहे हैं।"],
  [/^Card (\d+) of (\d+)$/, "कार्ड $1 / $2"],
  [/^(\d+) correct · (\d+) wrong · (\d+) attempted$/,
    "$1 सही · $2 ग़लत · $3 प्रयास किए"],
  [/^(\d+)\/(\d+) correct · (\d+)% accuracy$/,
    "$1/$2 सही · $3% सटीकता"],
  [/^(\d+) correct · (\d+) wrong · (\d+)%$/,
    "$1 सही · $2 ग़लत · $3%"],
  [/^Showing the latest (\d+) of (\d+) mistakes\.$/,
    "$2 गलतियों में से नवीनतम $1 दिखाई जा रही हैं।"],
  [/^(\d+) student\(s\) ranked · (\d+) joined the leaderboard\.$/,
    "$1 विद्यार्थी स्थान पर · $2 लीडरबोर्ड से जुड़े।"],
  [/^day streak · (\d+) due now$/, "दिन की लड़ी · $1 अभी देय"],
  [/^open mistakes · (\d+) bookmarked$/,
    "खुली गलतियाँ · $1 बुकमार्क किए"],
  [/^(Pending|Approved|Rejected|All) \((\d+)\)$/, (m) =>
    (I18N_HI[m[1]] || m[1]) + " (" + m[2] + ")"],
  [/^No (pending|approved|rejected|all) orders\.$/, (m) =>
    "कोई " + ({ pending: "लंबित", approved: "अनुमोदित",
      rejected: "अस्वीकृत", all: "" }[m[1]]) + " आदेश नहीं।"],
  [/^(\d+) of (\d+) topic notes — key points, formulas and common traps\. Print or save any note for offline revision\.$/,
    "$2 विषय नोट्स में से $1 — मुख्य बिंदु, सूत्र और आम गलतियाँ। किसी भी नोट को प्रिंट करें या ऑफ़लाइन दोहराव के लिए सुरक्षित करें।"],
  [/^Showing (\d+) of (\d+) matching notes\.$/,
    "$2 मेल खाते नोट्स में से $1 दिखाए जा रहे हैं।"],
  [/^Show all (\d+) notes$/, "सभी $1 नोट्स दिखाएँ"],
  [/^(\d{4}) · (\d+) questions$/, "$1 · $2 प्रश्न"],
  [/^Real counts from (\d+) questions in our bank \((.+)\)\. Bigger share = revise first\.$/,
    "हमारे बैंक के $1 प्रश्नों से असली संख्या ($2)। बड़ा हिस्सा = पहले दोहराएँ।"],
  [/^(\d+)% — (.+)$/, (m) => m[1] + "% — " + (I18N_HI[m[2]] || m[2])],
  [/^Your answer: (.+) — see the solution\.$/,
    "आपका उत्तर: $1 — हल देखें।"],
  [/^(.+) needs a free account$/, (m) =>
    (I18N_HI[m[1]] || m[1]) + " के लिए मुफ़्त खाता चाहिए"],
];

const I18N_SKIP = "script,style,textarea,[data-no-i18n],.qtext,.solution," +
  ".opt,.diagram,.fc-text,.fc-face .tag,.mini-face p,.note-card h3," +
  ".note-card ul,.rev-point,.task-title,.chapter-main b,.subject-head b," +
  ".weak-main b,.imp-row b,.breakdown summary b,.bd-topic a,.weight-name";
const _i18nTextOrig = new WeakMap();
const _i18nTextApplied = new WeakMap();
const _i18nAttrOrig = new WeakMap();
const I18N_ATTRS = ["placeholder", "title", "aria-label", "alt", "label"];

function translateString(source) {
  const core = String(source).replace(/\s+/g, " ").trim();
  if (!core) return null;
  if (Object.prototype.hasOwnProperty.call(I18N_HI, core)) {
    return I18N_HI[core];
  }
  for (const [re, rep] of I18N_PATTERNS) {
    const m = core.match(re);
    if (m) {
      return typeof rep === "function"
        ? rep(m)
        : core.replace(re, rep);
    }
  }
  return null;
}
/* Translate a standalone UI string (confirm/prompt dialogs). */
function trText(s) {
  if (currentLang !== "hi") return s;
  const out = translateString(s);
  return out == null ? s : out;
}
function _i18nSkipped(node) {
  const el = node.nodeType === 1 ? node : node.parentElement;
  return !el || !!el.closest(I18N_SKIP);
}
function _i18nTextNode(node) {
  if (_i18nSkipped(node)) return;
  const current = node.nodeValue;
  let source;
  if (_i18nTextApplied.get(node) === current &&
      _i18nTextOrig.has(node)) {
    source = _i18nTextOrig.get(node);
  } else {
    source = current;
    _i18nTextOrig.set(node, source);
  }
  let desired = source;
  if (currentLang === "hi") {
    const m = source.match(/^(\s*)([\s\S]*?)(\s*)$/);
    const out = m && translateString(m[2]);
    if (out != null) desired = m[1] + out + m[3];
  }
  if (desired !== current) node.nodeValue = desired;
  _i18nTextApplied.set(node, desired);
}
function _i18nElement(el) {
  if (_i18nSkipped(el)) return;
  let store = _i18nAttrOrig.get(el);
  for (const attr of I18N_ATTRS) {
    if (!el.hasAttribute || !el.hasAttribute(attr)) continue;
    const current = el.getAttribute(attr);
    if (!store) { store = {}; _i18nAttrOrig.set(el, store); }
    let rec = store[attr];
    if (!rec || rec.applied !== current) {
      rec = { orig: current, applied: current };
      store[attr] = rec;
    }
    let desired = rec.orig;
    if (currentLang === "hi") {
      const out = translateString(rec.orig);
      if (out != null) desired = out;
    }
    if (desired !== current) el.setAttribute(attr, desired);
    rec.applied = desired;
  }
}
let _i18nObserver = null;
function applyI18n(root) {
  root = root || document.body;
  if (!root) return;
  if (_i18nObserver) _i18nObserver.disconnect();
  try {
    if (root.nodeType === 3) _i18nTextNode(root);
    else if (root.nodeType === 1) _i18nElement(root);
    const walker = document.createTreeWalker(
      root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeType === 3) _i18nTextNode(node);
      else _i18nElement(node);
    }
    const titleOut = currentLang === "hi"
      ? translateString(document.title) : null;
    if (titleOut != null) document.title = titleOut;
    else if (currentLang === "en" && _i18nOrigTitle) {
      document.title = _i18nOrigTitle;
    }
  } finally {
    if (_i18nObserver && document.body) {
      _i18nObserver.observe(document.body, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: I18N_ATTRS,
      });
    }
  }
}
const _i18nOrigTitle = document.title;
function langToggleHtml() {
  return `<span class="lang-toggle" role="group" data-no-i18n ` +
    `aria-label="Language / भाषा">` +
    `<button type="button" data-lang="en" ` +
    `class="${currentLang === "en" ? "on" : ""}" ` +
    `aria-pressed="${currentLang === "en"}">EN</button>` +
    `<span class="lang-sep" aria-hidden="true">|</span>` +
    `<button type="button" data-lang="hi" ` +
    `class="${currentLang === "hi" ? "on" : ""}" ` +
    `aria-pressed="${currentLang === "hi"}">हिंदी</button></span>`;
}
function setLang(lang) {
  if (lang !== "en" && lang !== "hi") return;
  currentLang = lang;
  try { localStorage.setItem("pyqverse-lang", lang); } catch (e) {}
  document.documentElement.lang = lang;
  if (typeof renderChrome === "function") renderChrome();
  applyI18n(document.body);
  /* Questions/options/solutions come from the API in the chosen
     language, so refetch the current screen in the new language. */
  if (typeof route_ === "function") route_();
}
document.addEventListener("click", (e) => {
  const btn = e.target.closest && e.target.closest("[data-lang]");
  if (btn) setLang(btn.dataset.lang);
});
_i18nObserver = new MutationObserver((mutations) => {
  const roots = new Set();
  for (const mu of mutations) {
    if (mu.type === "characterData") roots.add(mu.target);
    else if (mu.type === "attributes") roots.add(mu.target);
    else mu.addedNodes.forEach(n => roots.add(n));
  }
  roots.forEach(r => { if (r.isConnected) applyI18n(r); });
});
applyI18n(document.body);

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function diffName(d) { return { 1: "Easy", 2: "Medium", 3: "Hard" }[d] || "Medium"; }
function fmt(n) { return Number(n || 0).toLocaleString("en-IN"); }
/* Scroll-reveal: mark cards/sections, reveal as they enter viewport. */
const _rvObs = ("IntersectionObserver" in window) ? new IntersectionObserver(es => {
  es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); _rvObs.unobserve(e.target); } });
}, { threshold: 0.08, rootMargin: "0px 0px -24px 0px" }) : null;
function armReveal(root) {
  if (!_rvObs) return;
  (root || document).querySelectorAll(
    ".card,.qcard,.step,.empty,.notice,h2,.cat-head,.hero > div").forEach((el, i) => {
    if (el.classList.contains("rv")) return;
    el.classList.add("rv");
    el.style.transitionDelay = Math.min(i % 4, 3) * 55 + "ms";
    _rvObs.observe(el);
  });
}
new MutationObserver(() => armReveal($app)).observe($app, { childList: true });
/* Dark mode: persisted, defaults to system preference (set in index.html). */
function themeBtnHtml() {
  const dark = document.documentElement.dataset.theme === "dark";
  return `<button class="theme-toggle" id="themeToggle" aria-label="${dark ? "Switch to light mode" : "Switch to dark mode"}" title="${dark ? "Light mode" : "Dark mode"}">` +
    (dark
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/></svg>') +
    `</button>`;
}
function wireTheme() {
  const b = document.getElementById("themeToggle");
  if (!b) return;
  b.onclick = () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("pyqverse_theme", next);
    renderChrome();
  };
}
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.add("show");
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 2600);
}

/* PostHog analytics (optional): the snippet is injected by the server
   only when POSTHOG_KEY is set, so window.posthog is usually absent
   and track() is a no-op. Privacy: anonymous ids only - never send
   email, name, or anything typed by the user in event properties. */
function track(event, props) {
  try {
    if (window.posthog && posthog.capture) posthog.capture(event, props || {});
  } catch (e) { /* analytics must never break the app */ }
}

async function api(path, opts) {
  opts = opts || {};
  const headers = Object.assign({ "Content-Type": "application/json" }, opts.headers || {});
  if (TOKEN) headers["Authorization"] = "Bearer " + TOKEN;
  headers["X-Lang"] = currentLang;
  const res = await fetch(path, Object.assign({}, opts, { headers }));
  let data = null;
  try { data = await res.json(); } catch (e) { /* empty body */ }
  if (!res.ok) {
    const err = new Error((data && (data.detail || data.error)) || ("HTTP " + res.status));
    err.status = res.status; err.data = data;
    throw err;
  }
  return data;
}
async function loadMe() {
  if (!TOKEN) { USER = null; renderChrome(); return; }
  try { USER = (await api("/api/me")).user; }
  catch (e) { TOKEN = null; localStorage.removeItem("pyqverse_token"); USER = null; }
  renderChrome();
}
async function loadExams() {
  if (!EXAMS) {
    const r = await api("/api/exams");
    EXAMS = r.exams;
    EXAM_CATEGORIES = r.categories || null;
  }
  return EXAMS;
}
/* Category tree for pickers. Server sends every category (Engineering,
   Medical, Govt Jobs, Banking, Defence, Law, Teaching, Boards, ...)
   with real counts; exams with zero questions are coming_soon and render
   disabled - never with invented counts. Falls back to grouping the flat
   exam list if an older API response has no categories. */
function categoryGroups(categories) {
  if (categories && categories.length) return categories;
  if (EXAM_CATEGORIES && EXAM_CATEGORIES.length) return EXAM_CATEGORIES;
  const byCat = {};
  (EXAMS || []).forEach(e => {
    const cat = e.category || "Other";
    (byCat[cat] = byCat[cat] || []).push(Object.assign(
      { available: e.questions > 0, coming_soon: !(e.questions > 0) }, e));
  });
  return Object.keys(byCat).map(name => ({ name, exams: byCat[name] }));
}
function availableExams() { return (EXAMS || []).filter(e => e.questions > 0); }
/* <select> options grouped by category; coming-soon exams are disabled. */
function examOptionsHtml(opts) {
  opts = opts || {};
  let html = opts.allLabel ? `<option value="">${esc(opts.allLabel)}</option>` : "";
  categoryGroups(opts.categories).forEach(cat => {
    html += `<optgroup label="${esc(cat.name)}">` + cat.exams.map(e =>
      e.available
        ? `<option value="${e.id}" ${opts.selected != null && e.id == opts.selected ? "selected" : ""}>${esc(e.name)} (${e.questions} PYQs)</option>`
        : `<option value="" disabled>${esc(e.name)} — coming soon</option>`
    ).join("") + `</optgroup>`;
  });
  return html;
}
/* Exam chips grouped by category. opts: attr, value(e), selected(e)->bool,
   isAvailable(e), label(e) - defaults suit question-bank exams. */
function examChipsHtml(opts) {
  const isAvail = opts.isAvailable || (e => e.available);
  const label = opts.label || (e => `${esc(e.code)} · ${e.questions}`);
  const rows = categoryGroups(opts.categories).map(cat =>
    `<div class="cat-row" data-cat="${esc(cat.name.toLowerCase())}"><span class="cat-label">${esc(cat.name)}</span>` +
    cat.exams.map(e => isAvail(e)
      ? `<button class="chip ${opts.selected(e) ? "sel" : ""}" ${opts.attr}="${esc(opts.value(e))}" data-search="${esc((e.code + " " + e.name + " " + cat.name).toLowerCase())}">${label(e)}</button>`
      : `<button class="chip soon" disabled title="Coming soon" data-search="${esc((e.code + " " + e.name + " " + cat.name).toLowerCase())}">${esc(e.code)} · Coming soon</button>`
    ).join("") + `</div>`).join("");
  return `<div class="exam-picker">
    <input type="search" class="exam-search" placeholder="Search exams — MPPSC, SSC, Bihar, NEET…"
      aria-label="Search exams" data-filter="chips">${rows}
    <p class="muted small exam-noresult" hidden>No exam matches your search.</p></div>`;
}
/* Live-filter exam chips by code/name/category; empty category rows hide. */
function filterExamChips(input) {
  const q = input.value.trim().toLowerCase();
  const picker = input.closest(".exam-picker");
  let anyVisible = false;
  picker.querySelectorAll(".cat-row").forEach(row => {
    let rowVisible = false;
    row.querySelectorAll(".chip").forEach(chip => {
      const hit = !q || (chip.dataset.search || "").includes(q);
      chip.style.display = hit ? "" : "none";
      if (hit) rowVisible = true;
    });
    row.style.display = rowVisible ? "" : "none";
    if (rowVisible) anyVisible = true;
  });
  const none = picker.querySelector(".exam-noresult");
  if (none) none.hidden = anyVisible;
}
/* Live-filter landing exam cards; empty category headings hide. */
function filterExamCards(input) {
  const q = input.value.trim().toLowerCase();
  document.querySelectorAll(".exam-card").forEach(card => {
    card.style.display =
      (!q || (card.dataset.search || "").includes(q)) ? "" : "none";
  });
  let any = false;
  document.querySelectorAll(".cat-head").forEach(head => {
    const grid = head.nextElementSibling;
    const visible = grid && [...grid.querySelectorAll(".exam-card")]
      .some(c => c.style.display !== "none");
    head.style.display = visible ? "" : "none";
    if (grid) grid.style.display = visible ? "" : "none";
    if (visible) any = true;
  });
  const none = document.getElementById("examNoResult");
  if (none) none.hidden = any;
}
async function loadOverview() {
  if (!OVERVIEW) OVERVIEW = await api("/api/overview");
  return OVERVIEW;
}

const NAV = [
  ["/", "Home", "home"], ["/chapters", "Chapters", "layers"],
  ["/daily", "Daily", "calendar"], ["/revision", "Revision", "refresh"],
  ["/library", "Library", "book"], ["/mock", "Tests", "clock"],
  ["/flashcards", "Flashcards", "cards"], ["/notes", "Notes", "book"],
  ["/papers", "Papers", "layers"], ["/planner", "Planner", "calendar"],
  ["/notebooks", "Notebooks", "notebook"],
  ["/mistakes", "Mistakes", "alert"], ["/leaderboard", "Leaderboard", "trophy"],
  ["/stats", "Stats", "chart"],
];
/* Nav labels stay in English in the markup; the i18n layer above
   translates them (and everything else) when Hindi is chosen. */
function navLabel(label) { return label; }
function renderChrome() {
  const route = location.hash.replace(/^#/, "") || "/";
  const navItems = NAV;
  $nav.innerHTML = navItems.map(([p, label]) =>
    `<a href="#${p}" class="${route === p || (p !== "/" && route.startsWith(p)) ? "active" : ""}">${navLabel(label)}</a>`).join("")
;
  const mobile = NAV.filter(([p]) => ["/", "/chapters", "/daily", "/mock"].includes(p));
  $bottom.innerHTML = mobile.map(([p, label, ico]) =>
    `<a href="#${p}" class="${route === p ? "active" : ""}">${ICONS[ico]}<span>${navLabel(label)}</span></a>`).join("")
    + `<button type="button" id="moreBtn" aria-label="More sections">${ICONS.layers}<span>More</span></button>`;
  const moreBtn = document.getElementById("moreBtn");
  if (moreBtn) moreBtn.onclick = () => {
    let sheet = document.getElementById("moreSheet");
    if (sheet) { sheet.remove(); return; }
    sheet = document.createElement("div");
    sheet.id = "moreSheet"; sheet.className = "more-sheet";
    sheet.innerHTML = NAV.map(([p, label, ico]) =>
      `<a href="#${p}">${ICONS[ico]}<span>${navLabel(label)}</span></a>`).join("")
;
    document.body.appendChild(sheet);
    sheet.querySelectorAll("a").forEach(a => a.onclick = () => sheet.remove());
  };
  if (USER) {
    const firstName = (USER.name || USER.email).split(" ")[0];
    const initial = (USER.name || USER.email).trim().charAt(0).toUpperCase();
    $userbox.innerHTML =
      `<a href="#/profile" class="avatar" title="Your profile" aria-label="Your profile">${esc(initial)}</a>` +
      `<a href="#/profile" class="who" data-no-i18n title="Your profile">${esc(firstName)}</a>` +
      langToggleHtml() + themeBtnHtml() +
      `<button class="btn secondary small" id="logoutBtn">Log out</button>`;
    wireTheme();
    document.getElementById("logoutBtn").onclick = async () => {
      /* Revoke the token server-side first (while we still hold it);
         local logout happens regardless of the result/timeout. */
      try {
        await Promise.race([
          api("/api/logout", { method: "POST", body: "{}" }),
          new Promise(r => setTimeout(r, 2000)),
        ]);
      } catch (e) { /* offline / old backend: local logout still proceeds */ }
      TOKEN = null; USER = null;
      localStorage.removeItem("pyqverse_token");
      toast("Logged out. See you tomorrow, aspirant.");
      renderChrome(); location.hash = "#/";
      if ((location.hash.replace(/^#/, "") || "/") === "/") route_();
    };
  } else {
    $userbox.innerHTML = langToggleHtml() + themeBtnHtml() +
      `<a class="btn secondary small" href="#/login">Log in</a>` +
      `<a class="btn small" href="#/register">Sign up free</a>`;
    wireTheme();
  }
}

function needLogin(feature, blurb) {
  $app.innerHTML = `<div class="empty" style="margin-top:2rem">
    <div class="e-ico">${ICONS.target}</div>
    <h3>${esc(feature)} needs a free account</h3>
    <p>${esc(blurb || "Your attempts, revision schedule, mistakes and bookmarks are saved to you — so the app remembers what you forget.")}</p>
    <a class="btn" href="#/register">Create free account</a>
    <a class="btn secondary" href="#/login">Log in</a>
    <p class="small muted" style="margin-top:1rem">Just browsing? The <a href="#/library">PYQ library</a> is open to guests.</p>
  </div>`;
}
function emptyState(icon, title, body, ctaHref, ctaLabel) {
  return `<div class="empty"><div class="e-ico">${ICONS[icon] || ICONS.book}</div>
    <h3>${esc(title)}</h3><p>${esc(body)}</p>
    ${ctaHref ? `<a class="btn" href="${ctaHref}">${esc(ctaLabel)}</a>` : ""}</div>`;
}

/* Per-question language: every card carries EN + Hindi together and has
   its own EN | हिंदी toggle. Default follows the app language; the
   toggle flips only that question (options + solution included).
   Maths/numbers/formulas are identical in both versions by construction. */
function qLang(q) {
  if (!q.question_hi) return "en";
  return q._lang || (currentLang === "hi" ? "hi" : "en");
}
function qText(q) { return qLang(q) === "hi" ? q.question_hi : q.question; }
function qOptions(q) {
  return (qLang(q) === "hi" && q.options_hi) ? q.options_hi : q.options;
}
function qSolution(q) {
  return (qLang(q) === "hi" && q.solution_hi) ? q.solution_hi : (q.solution || "");
}
function qLangToggleHtml(q) {
  if (!q.question_hi) return "";
  const lang = qLang(q);
  return `<span class="q-lang-toggle" role="group" data-no-i18n ` +
    `aria-label="Question language / प्रश्न की भाषा">` +
    `<button type="button" data-qlang="en" class="${lang === "en" ? "on" : ""}">EN</button>` +
    `<span class="lang-sep">|</span>` +
    `<button type="button" data-qlang="hi" class="${lang === "hi" ? "on" : ""}">हिंदी</button></span>`;
}
function wireQLangToggle(el, q, rerender) {
  el.querySelectorAll("[data-qlang]").forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      if (q._lang === btn.dataset.qlang) return;
      q._lang = btn.dataset.qlang;
      rerender();
    };
  });
}

function tags(q) {
  return `<div class="qmeta"><span class="tag exam">${esc(q.exam)}</span>` +
    `<span class="tag">${esc(q.subject)}</span><span class="tag">${esc(q.topic)}</span>` +
    (q.year ? `<span class="tag">${esc(q.year)}</span>` : "") +
    `<span class="tag diff${q.difficulty}">${diffName(q.difficulty)}</span>` +
    `<span class="tag">${esc(q.type)}</span></div>`;
}
function answerLabel(q) {
  const opts = qOptions(q);
  if (q.type === "MCQ" && opts) return "ABCD"[q.answer] + ". " + opts[q.answer];
  return String(q.answer);
}

/* Practice card. HARD RULE: the answer/solution are never in the question
   payload before an attempt, so there is no "Show solution" button until
   the server returns them after a submitted attempt. The one exception is
   a payload that already carries the answer (mistakes notebook - already
   attempted - and post-submit test review), where the button is allowed.
   opts: showBookmark, onAttempt, onBookmark, demo (guest check via API) */
function practiceCard(q, opts) {
  opts = opts || {};
  const el = document.createElement("div");
  el.className = "qcard";
  let inner = tags(q) +
    (opts.showBookmark
      ? `<button class="iconbtn ${q.bookmarked ? "on" : ""}" data-act="bm" title="Bookmark" aria-label="Bookmark">${q.bookmarked ? "★" : "☆"}</button>`
      : "") +
    `<div class="qtext">${esc(qText(q))}</div>` + diagramHtml(q);
  if (q.type === "MCQ") {
    inner += qOptions(q).map((o, i) =>
      `<button class="opt" data-opt="${i}"><span class="letter">${"ABCD"[i]}</span><span>${esc(o)}</span></button>`).join("");
  } else {
    inner += `<input type="number" step="any" class="nat-input" placeholder="Your numeric answer" aria-label="Numeric answer">`;
  }
  const preRevealed = "answer" in q;  // mistakes / post-submit review only
  inner += `<div class="qactions">
      <button class="btn small" data-act="check">Check answer</button>
      ${preRevealed ? `<button class="btn ghost small" data-act="solution">Show solution</button>` : ""}
      ${USER && !opts.demo ? `<span class="nb-wrap"><button class="btn ghost small" data-act="notebook">+ Notebook</button><span class="nb-menu" hidden></span></span>` : ""}
    </div><div class="slot"></div>`;
  el.innerHTML = inner;
  // per-question EN | हिंदी toggle sits in the meta row
  const qmeta = el.querySelector(".qmeta");
  if (q.question_hi && qmeta) {
    const wrap = document.createElement("span");
    wrap.innerHTML = qLangToggleHtml(q);
    qmeta.appendChild(wrap.firstChild);
    wireQLangToggle(el, q, () => {
      el.querySelector(".qtext").textContent = qText(q);
      const opts = qOptions(q) || [];
      el.querySelectorAll("[data-opt]").forEach((b, i) => {
        b.querySelector("span:last-child").textContent = opts[i] || "";
      });
      el.querySelectorAll("[data-qlang]").forEach(b =>
        b.classList.toggle("on", b.dataset.qlang === qLang(q)));
      const sol = el.querySelector(".solution");
      if (sol) sol.innerHTML =
        `<b class="ans">Answer: ${esc(answerLabel(q))}</b>\n${esc(qSolution(q))}`;
    });
  }
  // move bookmark into meta row
  const bm0 = el.querySelector('[data-act="bm"]');
  if (bm0) el.querySelector(".qmeta").appendChild(bm0);

  let chosen = null, answered = false;
  el.querySelectorAll("[data-opt]").forEach(btn => {
    btn.onclick = () => {
      if (answered) return;
      chosen = parseInt(btn.dataset.opt, 10);
      el.querySelectorAll("[data-opt]").forEach(b => b.classList.toggle("sel", b === btn));
    };
  });
  const slot = el.querySelector(".slot");
  function revealSolution() {
    if (!slot.querySelector(".solution")) {
      const d = document.createElement("div");
      d.className = "solution";
      d.innerHTML = `<b class="ans">Answer: ${esc(answerLabel(q))}</b>\n${esc(qSolution(q))}`;
      slot.appendChild(d);
    }
  }
  const solBtn = el.querySelector('[data-act="solution"]');
  if (solBtn) solBtn.onclick = revealSolution;
  const nbBtn = el.querySelector('[data-act="notebook"]');
  if (nbBtn) nbBtn.onclick = async () => {
    const menu = el.querySelector(".nb-menu");
    if (!menu.hidden) { menu.hidden = true; return; }
    menu.innerHTML = `<span class="nb-item muted">Loading…</span>`;
    menu.hidden = false;
    try {
      const r = await api("/api/notebooks");
      menu.innerHTML = r.notebooks.map(n =>
        `<button class="nb-item" data-nb="${n.id}">${esc(n.name)} <span class="muted">(${n.questions})</span></button>`).join("") +
        `<button class="nb-item nb-new" data-nb="new">+ New notebook…</button>`;
      menu.querySelectorAll("[data-nb]").forEach(b => b.onclick = async () => {
        try {
          let nbId = b.dataset.nb;
          if (nbId === "new") {
            const name = prompt(trText("Notebook name (e.g. Weak Topics, Last Week Revision):"));
            if (!name || !name.trim()) return;
            nbId = (await api("/api/notebooks", { method: "POST",
              body: JSON.stringify({ name: name.trim() }) })).notebook.id;
          }
          await api(`/api/notebooks/${nbId}/questions`, { method: "POST",
            body: JSON.stringify({ question_id: q.id }) });
          menu.hidden = true;
          toast("Saved to notebook.");
        } catch (e) { toast(e.message); }
      });
    } catch (e) { menu.innerHTML = `<span class="nb-item">${esc(e.message)}</span>`; }
  };
  const bmBtn = el.querySelector('[data-act="bm"]');
  if (bmBtn) bmBtn.onclick = async () => {
    try {
      const r = await api("/api/bookmarks", {
        method: "POST", body: JSON.stringify({ question_id: q.id }) });
      q.bookmarked = r.bookmarked;
      bmBtn.textContent = r.bookmarked ? "★" : "☆";
      bmBtn.classList.toggle("on", r.bookmarked);
      toast(r.bookmarked ? "Bookmarked — saved for later." : "Bookmark removed.");
      if (opts.onBookmark) opts.onBookmark();
    } catch (e) { toast(e.message); }
  };
  function markResult(correct, correctAnswer) {
    answered = true;
    el.querySelectorAll("[data-opt]").forEach(b => {
      const i = parseInt(b.dataset.opt, 10);
      if (i === correctAnswer) b.classList.add("correct");
      else if (i === chosen) b.classList.add("wrong");
    });
    revealSolution();
  }
  el.querySelector('[data-act="check"]').onclick = async () => {
    if (answered) return;
    if (q.type === "NAT") {
      const v = el.querySelector(".nat-input").value;
      chosen = v === "" ? null : parseFloat(v);
    }
    if (chosen === null || chosen === undefined || Number.isNaN(chosen)) {
      toast("Pick an answer first."); return;
    }
    if (opts.demo || !USER) {
      // Guest attempt: server checks it and only then returns the
      // answer + solution. Nothing is saved without an account.
      try {
        const r = await api("/api/guest/attempt", {
          method: "POST", body: JSON.stringify({ question_id: q.id, chosen }) });
        Object.assign(q, r.question);
        markResult(r.correct, r.question.answer);
        const fb = document.createElement("div");
        fb.className = "feedback " + (r.correct ? "ok" : "no");
        fb.innerHTML = r.correct
          ? "Correct! With a free account, this question would return for review in 1 day, then 3, then 7 — that's how it sticks."
          : "Not quite — with a free account this would land in your Mistakes notebook and come back tomorrow until you nail it.";
        slot.appendChild(fb);
        if (opts.onAttempt) opts.onAttempt(r);
      } catch (e) { toast(e.message); }
      return;
    }
    try {
      const r = await api("/api/attempt", {
        method: "POST", body: JSON.stringify({ question_id: q.id, chosen }) });
      Object.assign(q, r.question);
      markResult(r.correct, r.question.answer);
      const fb = document.createElement("div");
      fb.className = "feedback " + (r.correct ? "ok" : "no");
      fb.textContent = r.correct
        ? `Correct! Next review in ${r.card.interval_days} day(s) — on ${r.card.due_date}.`
        : "Not quite — scheduled again for tomorrow and added to your Mistakes notebook.";
      slot.appendChild(fb);
      if (opts.onAttempt) opts.onAttempt(r);
    } catch (e) { toast(e.message); }
  };
  return el;
}

/* ---------------- Landing (logged out) / Dashboard (logged in) ---------------- */
async function viewHome() {
  if (USER) return viewDashboard();
  $app.innerHTML = `<div class="skel" style="min-height:340px"></div>`;
  const ov = await loadOverview();
  const years = ov.coverage_year_min && ov.coverage_year_max ? `${ov.coverage_year_min}–${ov.coverage_year_max}` : "recent years";
  const olderNote = ov.older_questions ? `Plus ${fmt(ov.older_questions)} older questions from ${ov.older_year_min}–${ov.older_year_max} papers.` : "";
  const examCount = ov.exams.filter(e => e.available).length;
  let html = `<section class="hero">
    <div>
      <p class="eyebrow">India's exams — GATE · JEE · NEET · UPSC · SSC · Banking · State PSC &amp; more</p>
      <h1>Remember what you study, <span class="hl">PYQ by PYQ.</span></h1>
      <p class="lede">Tell PYQVerse what you studied today. It builds a 5-question
      revision set from real previous-year questions — easy, medium, hard — and
      brings each question back right before you'd forget it.</p>
      <div class="hero-cta">
        <a class="btn big" href="#/register">Start revising — free</a>
        <a class="btn secondary big" href="#/library">Browse the library</a>
      </div>
      <div class="trust-row">
        <span>${ICONS.check} Real PYQs, honest counts</span>
        <span>${ICONS.check} Solution only after you attempt</span>
        <span>${ICONS.check} Free daily revision + mock</span>
        <span>${ICONS.check} Installs on your phone, works offline</span>
      </div>
    </div>
    <div class="phone-stage" aria-hidden="true">
      <div class="phone phone-back"><img src="data:image/png;base64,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" alt="" loading="lazy"></div>
      <div class="phone phone-main"><img src="data:image/png;base64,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" alt="PYQVerse daily challenge on a phone"></div>
      <div class="float-chip chip-a">${ICONS.flame}<span><b>Daily streak</b><small>goal + challenge, every day</small></span></div>
      <div class="float-chip chip-b">${ICONS.refresh}<span><b>Smart revision</b><small>reviews return before you forget</small></span></div>
    </div>
  </section>
  <section class="proof-strip" aria-label="PYQVerse in numbers">
    <div class="ps"><b data-count="${ov.total_questions}">${fmt(ov.total_questions)}</b><span>real PYQs with solutions</span></div>
    <div class="ps"><b>${examCount}</b><span>Indian exams covered</span></div>
    <div class="ps"><b>${esc(years)}</b><span>main paper years (50+ questions each)</span></div>
    <div class="ps"><b>Free</b><span>for every aspirant</span></div>
  </section>
  ${olderNote ? `<p class="lp-sub center" style="margin-top:10px">${esc(olderNote)}</p>` : ""}
  <section class="lp-sec">
    <p class="eyebrow center">Everything in one place</p>
    <h2 class="lp-h">Built for the full routine, not just practice</h2>
    <p class="lp-sub">Chapter-wise PYQs, daily challenge, mocks, flashcards, short notes and a
    planner — the whole revision loop, in one free account.</p>
    <div class="quick">
      <a class="card hoverable" href="#/chapters"><div class="stat-ico">${ICONS.layers}</div>
        <h3>Chapter-wise PYQs</h3><p>Every subject split into chapters with real counts — practise one chapter at a time and watch progress fill up.</p></a>
      <a class="card hoverable" href="#/daily"><div class="stat-ico amber">${ICONS.calendar}</div>
        <h3>Daily challenge &amp; goal</h3><p>A fresh 10-question challenge every day, a daily goal you set, and a streak worth protecting.</p></a>
      <a class="card hoverable" href="#/mock"><div class="stat-ico">${ICONS.clock}</div>
        <h3>Mocks + custom tests</h3><p>Build your own test — chapters, difficulty, count, time — then get subject and chapter-wise score analysis.</p></a>
      <a class="card hoverable" href="#/flashcards"><div class="stat-ico">${ICONS.cards}</div>
        <h3>Formula flashcards</h3><p>Key formulas for major exams, flip-and-revise style. Mark what you know; the rest keeps coming back.</p></a>
      <a class="card hoverable" href="#/notes"><div class="stat-ico amber">${ICONS.book}</div>
        <h3>Short notes</h3><p>Topic notes with key points, formulas and common traps — revise a chapter in minutes, print or save offline.</p></a>
      <a class="card hoverable" href="#/mistakes"><div class="stat-ico">${ICONS.alert}</div>
        <h3>Mistakes notebook</h3><p>Every wrong answer is saved and rescheduled until you fix it. Your weakest questions get the most practice.</p></a>
      <a class="card hoverable" href="#/planner"><div class="stat-ico">${ICONS.target}</div>
        <h3>Study planner</h3><p>Plan topics day by day with a focus timer, so revision sets always match what you actually studied.</p></a>
      <a class="card hoverable" href="#/stats"><div class="stat-ico">${ICONS.chart}</div>
        <h3>Score analysis</h3><p>Weak chapters, accuracy trend, time per question — from your real attempts, nothing estimated.</p></a>
    </div>
  </section>
  <section class="lp-sec">
    <p class="eyebrow center">How it works</p>
    <h2 class="lp-h">Three steps. Five questions. Every day.</h2>
    <div class="steps">
      <div class="card step"><div class="n">1</div><h3>Mark today's topic</h3>
        <p>Finished Network Theorems in class? One tap tells PYQVerse what you studied.</p></div>
      <div class="card step"><div class="n">2</div><h3>Get 5 PYQs, mixed difficulty</h3>
        <p>A fresh set from that topic — 2 easy, 2 medium, 1 hard — solution revealed only after you answer.</p></div>
      <div class="card step"><div class="n">3</div><h3>Reviews return on schedule</h3>
        <p>Correct answers push the next review out (1 → 3 → 7 → 16 days). Misses come back tomorrow and sit in your Mistakes notebook until fixed.</p></div>
    </div>
  </section>
  <section class="lp-sec demo-sec">
    <div>
      <p class="eyebrow">No sign-up needed to try</p>
      <h2 class="lp-h left">Attempt first.<br>Solution after.</h2>
      <p class="lp-sub left">This is a real question from the live bank — the same rule applies
      everywhere in PYQVerse. No peeking, no passive reading. You think, you answer,
      then the solution teaches you.</p>
      <a class="btn big" href="#/register">Create free account</a>
    </div>
    <div class="demo-wrap"><span class="demo-badge">Try 3 real PYQs — no login</span>
      <div class="demo-tabs" id="demoTabs" role="tablist" aria-label="Demo questions"></div>
      <div id="demoSlot"></div>
      <div class="demo-foot"><span id="demoScore" class="muted small"></span>
      <button class="btn secondary small" id="demoNext" hidden>Next question →</button></div></div>
  </section>
  <section class="lp-sec">
  <p class="eyebrow center">Question bank</p>
  <h2 class="lp-h">${examCount} exams, one account</h2>
  <p class="lp-sub">Honest counts from the live bank — a curated, growing set, not a scraped dump.
  Search your exam and see exactly how many questions wait for you.</p>
  <input type="search" class="exam-search" placeholder="Search your exam — MPPSC, SSC CGL, Bihar Police, NEET…"
    aria-label="Search exams" data-filter="cards">
  <div id="examNoResult" class="empty" hidden><h3>No exam matches your search</h3>
    <p>Try a shorter name — MPPSC, SSC, NEET, Banking…</p></div>
  `;
  const ovById = {};
  ov.exams.forEach(e => { ovById[e.id] = e; });
  categoryGroups(ov.categories).forEach(cat => {
    html += `<h3 class="cat-head">${esc(cat.name)}</h3><div class="grid cols4">`;
    cat.exams.forEach(e => {
      if (e.available) {
        const full = ovById[e.id] || e;
        html += `<a class="card hoverable exam-card" href="#/library" data-exam-link="${e.id}" data-search="${esc((e.code + " " + e.name + " " + cat.name).toLowerCase())}" style="color:var(--ink)">
          <div class="code">${esc(e.code)}</div>
          <div class="count">${fmt(e.questions)} <small>questions</small></div>
          <div class="muted small">${esc(e.name.replace(/\s*\(.*\)/, ""))}${full.subjects != null ? ` · ${full.subjects} subjects · ${full.topics} topics` : ""}</div>
        </a>`;
      } else {
        html += `<div class="card exam-card soon" data-search="${esc((e.code + " " + e.name + " " + cat.name).toLowerCase())}">
          <div class="code">${esc(e.code)}</div>
          <div class="count soon-text">Coming soon</div>
          <div class="muted small">${esc(e.name.replace(/\s*\(.*\)/, ""))}</div>
        </div>`;
      }
    });
    html += `</div>`;
  });
  html += `</section>
  <section class="lp-sec faq-sec">
    <p class="eyebrow center">Questions</p>
    <h2 class="lp-h">Before you ask</h2>
    <div class="faq">
      <details><summary>Are these real previous-year questions?</summary>
        <p>Yes — questions come from real exam papers, organised exam-wise, subject-wise and
        chapter-wise, with the paper year shown on every question. Counts on this page come from
        the live bank; we do not inflate them.</p></details>
      <details><summary>Why is the solution hidden until I attempt?</summary>
        <p>Because reading solutions feels like learning but rarely is. Attempting first forces
        recall, and your result decides when the question returns — tomorrow if you miss it,
        later and later as you master it.</p></details>
      <details><summary>Which exams are covered?</summary>
        <p>${examCount} Indian exams — GATE, JEE, NEET, UPSC, SSC, Banking, Railway, State PSC,
        Police, Teaching and more. Search the question bank above to see your exam's exact count.</p></details>
      <details><summary>Does it work on my phone?</summary>
        <p>Yes. PYQVerse installs on your home screen like an app, your login stays saved for
        30 days, and your progress syncs to your account — start on the phone, continue on a laptop.</p></details>
      <details><summary>What happens to my data?</summary>
        <p>Your attempts, bookmarks, mistakes and streak are saved to your account so revision
        scheduling works across devices. We do not sell your data or show ads. Details are in the
        <a href="/privacy">Privacy Policy</a>.</p></details>
    </div>
  </section>
  <section class="final-cta">
    <h2>Your next revision set is<br>five questions away.</h2>
    <p>Today's topic in, real PYQs out — and they come back
    right before you'd forget them.</p>
    <div class="hero-cta" style="justify-content:center;margin-bottom:0">
      <a class="btn big light" href="#/register">Start revising — free</a>
      <a class="btn big outline-light" href="#/library">Browse ${fmt(ov.total_questions)} questions</a>
    </div>
  </section>`;
  $app.innerHTML = html;
  document.querySelectorAll("[data-count]").forEach(el => {
    const target = parseInt(el.dataset.count, 10) || 0;
    if (!target || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t0 = performance.now(), dur = 1100;
    (function tick(t) {
      const p = Math.min(1, (t - t0) / dur);
      el.textContent = fmt(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
    })(t0);
  });
  /* Interactive demo: 3 real PYQs from the live bank (different exams),
     guest attempt — answer + solution only after choosing. No login. */
  (async () => {
    const slot = document.getElementById("demoSlot");
    if (!slot) return;
    let pool = ov.demo_question ? [ov.demo_question] : [];
    try {
      const r = await api("/api/questions?type=MCQ&difficulty=2&limit=60");
      const seenExam = new Set(pool.map(q => q.exam));
      for (const q of r.questions) {
        if (pool.length >= 3) break;
        if (!seenExam.has(q.exam) && q.options && q.options.length >= 4) {
          pool.push(q); seenExam.add(q.exam);
        }
      }
    } catch (e) { /* demo_question alone still works */ }
    if (!pool.length) { slot.innerHTML = `<div class="card">Demo loading…</div>`; return; }
    const tabs = document.getElementById("demoTabs");
    const nextBtn = document.getElementById("demoNext");
    const scoreEl = document.getElementById("demoScore");
    const results = pool.map(() => null);
    let cur = 0;
    const renderTabs = () => {
      tabs.innerHTML = pool.map((q, i) =>
        `<button role="tab" data-i="${i}" class="demo-tab${i === cur ? " active" : ""}${results[i] === true ? " ok" : results[i] === false ? " no" : ""}"
          aria-selected="${i === cur}">${esc(q.exam)}${q.year ? " · " + q.year : ""}${results[i] === true ? " ✓" : results[i] === false ? " ✕" : ""}</button>`).join("");
      tabs.querySelectorAll(".demo-tab").forEach(b => b.onclick = () => show(+b.dataset.i));
      const done = results.filter(r => r !== null).length;
      const right = results.filter(r => r === true).length;
      scoreEl.textContent = done ? `Demo score: ${right}/${done} correct` +
        (done === pool.length ? " — imagine this daily, scheduled by memory science." : "") : "";
    };
    const show = i => {
      cur = i; renderTabs();
      slot.innerHTML = "";
      slot.appendChild(practiceCard(pool[i], { demo: true, onAttempt: r => {
        results[i] = !!r.correct; renderTabs();
        const nxt = results.findIndex(x => x === null);
        nextBtn.hidden = nxt === -1;
        if (nxt !== -1) nextBtn.onclick = () => show(nxt);
      }}));
      nextBtn.hidden = results[i] === null || !results.includes(null);
      if (!nextBtn.hidden) nextBtn.onclick = () => show(results.findIndex(x => x === null));
    };
    show(0);
  })();
  document.querySelectorAll("[data-exam-link]").forEach(a => a.onclick = () => {
    LIB = { exam: parseInt(a.dataset.examLink, 10), subject: null, topic: null };
  });
}

async function viewDashboard() {
  $app.innerHTML = `<div class="skel"></div><div class="skel" style="margin-top:1rem"></div>`;
  const [stats, today, exams, daily] = await Promise.all([
    api("/api/stats"), api("/api/study/today"), loadExams(),
    api("/api/daily").catch(() => null)]);
  const studied = today.topics;
  const hour = new Date().getHours();
  const greet = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  let html = `<p class="eyebrow">${new Date().toLocaleDateString(currentLang === "hi" ? "hi-IN" : "en-IN", { weekday: "long", day: "numeric", month: "long" })}</p>
    <h1>${greet}${USER.name ? ", " + esc(USER.name.split(" ")[0]) : ", aspirant"}.</h1>
    <div class="grid cols4">
      <div class="card"><div class="stat-ico amber">${ICONS.flame}</div>
        <div class="stat-num">${stats.streak}</div><div class="stat-label">day streak — keep it alive</div></div>
      <div class="card"><div class="stat-ico">${ICONS.refresh}</div>
        <div class="stat-num">${stats.due_count}</div><div class="stat-label">revision questions due now</div></div>
      <div class="card"><div class="stat-ico">${ICONS.target}</div>
        <div class="stat-num">${stats.accuracy == null ? "—" : stats.accuracy + "%"}</div>
        <div class="stat-label">accuracy over ${stats.attempts} attempts</div></div>
      <div class="card"><div class="stat-ico amber">${ICONS.alert}</div>
        <div class="stat-num">${stats.mistakes}</div><div class="stat-label">mistakes waiting to be fixed</div></div>
    </div>
    ${daily ? `<div class="card goal-card" style="margin-top:1rem">
      <div class="goal-ring" style="--pct:${Math.min(100, Math.round(100 * daily.done_today / daily.goal))}">
        <b>${daily.done_today}/${daily.goal}</b><span>today</span></div>
      <div style="flex:1">
        <h3 style="margin:0">Daily goal ${daily.goal_met ? "— smashed it. 🎉" : ""}</h3>
        <p class="muted small" style="margin:.25rem 0 .6rem">${daily.done_today} of ${daily.goal} questions attempted today ·
        ${daily.challenge.completed ? "daily challenge complete ✓"
          : `daily challenge: ${daily.challenge.attempted_ids.length}/${daily.challenge.total} done`}</p>
        <div class="progressbar"><div style="width:${Math.min(100, Math.round(100 * daily.done_today / daily.goal))}%"></div></div>
      </div>
      <a class="btn" href="#/daily">${daily.challenge.completed ? "View daily" : "Take today's challenge"}</a>
    </div>` : ""}
    <div class="card" style="margin-top:1rem">
      <h3 style="margin-top:0">What did you study today?</h3>
      <p class="muted small" style="margin-top:-.2rem">Mark a topic and today's fresh revision set is built from its PYQs.</p>
      ${studied.length
        ? `<div style="margin-bottom:.6rem">${studied.map(t =>
            `<span class="chip sel">✓ ${esc(t.subject)} · ${esc(t.name)}</span>`).join("")}</div>`
        : ""}
      <div class="toolbar">
        <div><label class="flabel">Exam</label><select id="stExam"></select></div>
        <div><label class="flabel">Subject</label><select id="stSubject"></select></div>
        <div><label class="flabel">Topic</label><select id="stTopic"></select></div>
        <div class="shrink"><button class="btn" id="stBtn">Mark studied</button></div>
      </div><div id="stMsg"></div>
    </div>
    <div class="quick" style="margin-top:1rem">
      <a class="card hoverable" href="#/revision"><div class="stat-ico">${ICONS.refresh}</div>
        <h3>Today's revision</h3><p>${stats.due_count} due + a fresh set from today's topics.</p></a>
      <a class="card hoverable" href="#/mock"><div class="stat-ico">${ICONS.clock}</div>
        <h3>Timed mock</h3><p>${earlyAccess() || USER.plan !== "free" ? "Unlimited mocks, up to 100 questions." : "1 mock today, up to 15 questions."}</p></a>
      <a class="card hoverable" href="#/chapters"><div class="stat-ico">${ICONS.layers}</div>
        <h3>Chapter-wise practice</h3><p>Pick a chapter, solve its PYQs one by one, track progress.</p></a>
      <a class="card hoverable" href="#/flashcards"><div class="stat-ico">${ICONS.cards}</div>
        <h3>Formula flashcards</h3><p>Five-minute formula revision between study sessions.</p></a>
      <a class="card hoverable" href="#/notebooks"><div class="stat-ico">${ICONS.notebook}</div>
        <h3>Your notebooks</h3><p>Saved questions, organised your way.</p></a>
    </div>`;
  $app.innerHTML = html;
  const exSel = document.getElementById("stExam");
  const suSel = document.getElementById("stSubject");
  const toSel = document.getElementById("stTopic");
  exSel.innerHTML = examOptionsHtml();
  function fillSubjects() {
    const ex = exams.find(e => e.id == exSel.value);
    suSel.innerHTML = ex ? ex.subjects.map(s => `<option value="${s.id}">${esc(s.name)} (${s.questions})</option>`).join("") : "";
    fillTopics();
  }
  function fillTopics() {
    const ex = exams.find(e => e.id == exSel.value);
    const su = ex && ex.subjects.find(s => s.id == suSel.value);
    toSel.innerHTML = su ? su.topics.map(t => `<option value="${t.id}">${esc(t.name)} (${t.questions} PYQ${t.questions === 1 ? "" : "s"})</option>`).join("") : "";
  }
  exSel.onchange = fillSubjects; suSel.onchange = fillTopics;
  fillSubjects();
  document.getElementById("stBtn").onclick = async () => {
    try {
      await api("/api/study", { method: "POST", body: JSON.stringify({ topic_id: parseInt(toSel.value, 10) }) });
      document.getElementById("stMsg").innerHTML =
        `<div class="feedback ok">Marked. Your revision set now includes this topic — <a href="#/revision">revise now →</a></div>`;
      toast("Topic marked as studied.");
    } catch (e) { toast(e.message); }
  };
}

/* ---------------- Revision ---------------- */
let REV = { queue: [], idx: 0, done: 0, correct: 0 };
async function viewRevision() {
  if (!USER) { needLogin("Revision"); return; }
  $app.innerHTML = `<h1>Today's revision</h1><div class="skel"></div>`;
  let data;
  try { data = await api("/api/revision/today"); }
  catch (e) { $app.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  REV = { queue: [], idx: 0, done: 0, correct: 0 };
  data.due.forEach(q => REV.queue.push(Object.assign({}, q, { _kind: "Due review" })));
  data.fresh.forEach(q => REV.queue.push(Object.assign({}, q, { _kind: "Fresh · from today's topics" })));
  let html = `<p class="eyebrow">Spaced repetition</p><h1>Today's revision</h1>
    <p class="muted">${data.due.length} due review(s) · ${data.fresh.length} fresh question(s).
    Due reviews are always unlimited${USER.plan === "free" ? "; includes 2 fresh sets a day" : ""}.</p>`;
  if (data.fresh_blocked) {
    html += `<div class="notice"><b>Fresh sets used up for today.</b> Due reviews still work — come back tomorrow for a fresh set.</div>`;
  }
  html += `<div class="progressbar" style="margin:1rem 0"><div id="revBar" style="width:0%"></div></div>
    <div id="revSlot"></div><div id="revFoot" style="margin-top:.4rem"></div>`;
  $app.innerHTML = html;
  if (!REV.queue.length) {
    document.getElementById("revSlot").innerHTML = emptyState("refresh",
      "Nothing due right now",
      "Mark a topic as studied on your dashboard and a fresh set of 5 PYQs (easy / medium / hard) will be built from it.",
      "#/", "Go to dashboard");
    return;
  }
  renderRevStep();
}
function renderRevStep() {
  const slot = document.getElementById("revSlot");
  const foot = document.getElementById("revFoot");
  const bar = document.getElementById("revBar");
  if (!slot) return;
  if (REV.idx >= REV.queue.length) {
    bar.style.width = "100%";
    slot.innerHTML = `<div class="card score-hero">
      <div class="stat-ico" style="margin:0 auto .7rem">${ICONS.check}</div>
      <div class="big">${REV.correct}/${REV.done}</div>
      <h3>Session complete</h3>
      <p class="muted">Correct answers push the next review further out
      (1 → 3 → 7 → 16… days); misses return tomorrow. That's the whole game.</p></div>`;
    foot.innerHTML = `<div class="qactions" style="justify-content:center">
      <button class="btn" id="revMore">Get another fresh set</button>
      <a class="btn secondary" href="#/mistakes">Review mistakes</a>
      <a class="btn ghost" href="#/">Dashboard</a></div>`;
    document.getElementById("revMore").onclick = async () => {
      try {
        const r = await api("/api/revision/new", { method: "POST", body: "{}" });
        r.fresh.forEach(q => REV.queue.push(Object.assign({}, q, { _kind: "Fresh set" })));
        foot.innerHTML = ""; renderRevStep();
      } catch (e) {
        foot.innerHTML = `<div class="notice">${esc(e.message)}
         </div>`;
      }
    };
    return;
  }
  const q = REV.queue[REV.idx];
  bar.style.width = Math.round(100 * REV.idx / REV.queue.length) + "%";
  slot.innerHTML = `<p class="muted small" style="font-weight:650">Question ${REV.idx + 1} of ${REV.queue.length} · ${esc(q._kind)}</p>`;
  const card = practiceCard(q, {
    showBookmark: true,
    onAttempt: (r) => {
      REV.done += 1; if (r.correct) REV.correct += 1;
      foot.innerHTML = `<button class="btn" id="revNext">${REV.idx === REV.queue.length - 1 ? "Finish session" : "Next question →"}</button>`;
      document.getElementById("revNext").onclick = () => {
        REV.idx += 1; foot.innerHTML = ""; renderRevStep();
        window.scrollTo({ top: 0, behavior: "smooth" });
      };
    },
  });
  slot.appendChild(card);
  foot.innerHTML = "";
}

/* ---------------- PYQ Library ---------------- */
let LIB = { exam: null, subject: null, topic: null, reload: null };
async function viewLibrary() {
  const exams = await loadExams();
  if (!LIB.exam || !exams.some(e => e.id == LIB.exam && e.questions > 0))
    LIB.exam = (availableExams()[0] || exams[0] || {}).id;
  const total = exams.reduce((a, e) => a + e.questions, 0);
  $app.innerHTML = `<p class="eyebrow">${fmt(total)} curated questions · solution after you attempt</p>
    <h1>PYQ Library</h1>
    <p class="muted">Browsing is free for guests. ${USER
      ? "Checking an answer saves it to your revision schedule."
      : '<a href="#/register">Create a free account</a> to save attempts, bookmarks and mistakes.'}</p>
    <div id="libExams">${examChipsHtml({ attr: "data-exam", value: e => e.id,
      selected: e => e.id == LIB.exam })}</div>
    <div id="libTree" style="margin:.6rem 0"></div>
    <div class="card" style="padding:1rem 1.15rem;margin-bottom:1rem"><div class="toolbar">
      <div style="flex:2"><label class="flabel">Search questions</label>
        <input type="text" id="libQ" placeholder="e.g. entropy, semaphore, pendulum…"></div>
      <div><label class="flabel">Year</label><select id="libYear"><option value="">All years</option></select></div>
      <div><label class="flabel">Difficulty</label><select id="libDiff">
        <option value="">All levels</option><option value="1">Easy</option>
        <option value="2">Medium</option><option value="3">Hard</option></select></div>
      <div class="shrink"><button class="btn" id="libGo">Filter</button></div>
    </div></div>
    <div id="libList"><div class="skel"></div></div>`;
  document.querySelectorAll("[data-exam]").forEach(b => b.onclick = () => {
    LIB = { exam: parseInt(b.dataset.exam, 10), subject: null, topic: null, reload: null };
    viewLibrary();
  });
  renderLibTree(exams);
  try {
    const pr = await api("/api/papers?exam_id=" + LIB.exam);
    const years = pr.papers.map(x => x.year).filter(Boolean).sort((a, b) => b - a);
    const yearSel = document.getElementById("libYear");
    if (yearSel) yearSel.innerHTML = `<option value="">All years</option>` +
      years.map(y => `<option>${y}</option>`).join("");
  } catch (e) { /* year filter stays All */ }
  let libOffset = 0;
  async function load(more) {
    const p = new URLSearchParams();
    p.set("exam", LIB.exam);
    if (LIB.topic) p.set("topic", LIB.topic);
    else if (LIB.subject) p.set("subject", LIB.subject);
    const y = document.getElementById("libYear").value;
    const d = document.getElementById("libDiff").value;
    const s = document.getElementById("libQ").value.trim();
    if (y) p.set("year", y); if (d) p.set("difficulty", d); if (s) p.set("q", s);
    const list = document.getElementById("libList");
    if (!more) { libOffset = 0; list.innerHTML = `<div class="skel"></div>`; }
    p.set("limit", "20"); p.set("offset", String(libOffset));
    try {
      const r = await api("/api/questions?" + p.toString());
      if (!more) {
        list.innerHTML = `<p class="muted small" style="font-weight:650">${r.count} question${r.count === 1 ? "" : "s"} — showing 20 at a time</p>`;
        if (!r.count) {
          list.innerHTML += emptyState("book", "No questions match those filters",
            "Try clearing the search or picking a different topic — the bank is curated and growing, so some corners are still thin.", null, null);
        }
      }
      const oldBtn = document.getElementById("libMore");
      if (oldBtn) oldBtn.remove();
      r.questions.forEach(q => list.appendChild(practiceCard(q,
        { showBookmark: !!USER, demo: !USER })));
      libOffset += r.questions.length;
      if (r.has_more) {
        const btn = document.createElement("button");
        btn.className = "btn secondary"; btn.id = "libMore";
        btn.textContent = `Load more (${r.count - libOffset} left)`;
        btn.onclick = () => load(true);
        list.appendChild(btn);
      }
    } catch (e) { list.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
  }
  document.getElementById("libGo").onclick = () => load(false);
  document.getElementById("libQ").addEventListener("keydown", e => { if (e.key === "Enter") load(false); });
  LIB.reload = () => load(false);
  load(false);
}
function renderLibTree(exams) {
  const ex = exams.find(e => e.id == LIB.exam);
  const tree = document.getElementById("libTree");
  if (!tree || !ex) { if (tree) tree.innerHTML = ""; return; }
  let html = `<button class="chip ${!LIB.subject ? "sel" : ""}" data-subj="">All subjects</button>`;
  ex.subjects.forEach(s => {
    html += `<button class="chip ${LIB.subject == s.id && !LIB.topic ? "sel" : ""}" data-subj="${s.id}">${esc(s.name)} (${s.questions})</button>`;
  });
  if (LIB.subject) {
    const su = ex.subjects.find(s => s.id == LIB.subject);
    html += `<div style="margin-top:.35rem">` + su.topics.map(t =>
      `<button class="chip ${LIB.topic == t.id ? "sel" : ""}" data-topic="${t.id}">${esc(t.name)} (${t.questions})</button>`).join("") + `</div>`;
  }
  tree.innerHTML = html;
  tree.querySelectorAll("[data-subj]").forEach(b => b.onclick = () => {
    LIB.subject = b.dataset.subj ? parseInt(b.dataset.subj, 10) : null;
    LIB.topic = null; renderLibTree(exams); if (LIB.reload) LIB.reload();
  });
  tree.querySelectorAll("[data-topic]").forEach(b => b.onclick = () => {
    LIB.topic = parseInt(b.dataset.topic, 10); renderLibTree(exams); if (LIB.reload) LIB.reload();
  });
}

/* ---------------- Tests: mock + custom builder ---------------- */
let MOCK = null;
async function viewMock() { return viewTests("mock"); }
async function viewCustom() { return viewTests("custom"); }
async function viewTests(tab) {
  if (!USER) { needLogin("Tests", "Timed tests save every attempt to your revision schedule and mistakes notebook."); return; }
  const exams = await loadExams();
  $app.innerHTML = `<p class="eyebrow">Exam-hall mode</p><h1>Tests</h1>
    <div class="tabs">
      <a href="#/mock" class="${tab === "mock" ? "active" : ""}">Mock test</a>
      <a href="#/custom" class="${tab === "custom" ? "active" : ""}">Custom test builder</a>
    </div>
    <div id="testBody"></div><div id="mkSlot" style="margin-top:1rem"></div>`;
  if (tab === "custom") return renderCustomBuilder(exams);
  document.getElementById("testBody").innerHTML = `
    <p class="muted">A timed set drawn across topics — 2 minutes per question.
    ${earlyAccess() || USER.plan !== "free" ? "Unlimited mocks, up to 100 questions, full-paper mode." : "1 mock a day, up to 15 questions."}</p>
    <div class="card"><div class="toolbar">
      <div><label class="flabel">Exam</label><select id="mkExam">${examOptionsHtml()}</select></div>
      <div><label class="flabel">Subject (optional)</label><select id="mkSubject"><option value="">All subjects</option></select></div>
      <div><label class="flabel">Questions</label><select id="mkCount">
        <option>5</option><option>10</option><option selected>15</option>
        ${(USER.plan !== "free" || earlyAccess()) ? "<option>30</option><option>65</option><option>100</option>" : ""}</select></div>
      <div class="shrink"><button class="btn" id="mkStart">Start mock</button></div>
    </div><div id="mkMsg"></div></div>`;
  const exSel = document.getElementById("mkExam");
  const suSel = document.getElementById("mkSubject");
  function fill() {
    const ex = exams.find(e => e.id == exSel.value);
    suSel.innerHTML = `<option value="">All subjects</option>` +
      (ex ? ex.subjects.map(s => `<option value="${s.id}">${esc(s.name)} (${s.questions})</option>`).join("") : "");
  }
  exSel.onchange = fill; fill();
  document.getElementById("mkStart").onclick = async () => {
    try {
      const body = { exam_id: parseInt(exSel.value, 10),
                     count: parseInt(document.getElementById("mkCount").value, 10) };
      if (suSel.value) body.subject_id = parseInt(suSel.value, 10);
      const r = await api("/api/mock", { method: "POST", body: JSON.stringify(body) });
      if (!r.questions.length) {
        document.getElementById("mkMsg").innerHTML =
          `<div class="feedback warn">No questions in that selection yet — try all subjects.</div>`;
        return;
      }
      startTest(r.questions, r.questions.length * (r.seconds_per_question || 120),
                "mock", "Mock test", r.session_id);
      document.getElementById("mkSlot").scrollIntoView({ behavior: "smooth" });
    } catch (e) {
      document.getElementById("mkMsg").innerHTML =
        `<div class="notice">${esc(e.message)}</div>`;
    }
  };
}
function fmtTime(s) {
  const m = Math.floor(s / 60), ss = s % 60;
  return m + ":" + String(ss).padStart(2, "0");
}
function startTest(qs, totalSeconds, kind, title, sessionId) {
  MOCK = { qs, answers: {}, idx: 0, left: totalSeconds, timer: null,
           kind, title, sessionId, startedAt: Date.now(), perQ: {}, qSince: Date.now() };
  renderMockRun();
  const slot = document.getElementById("mkSlot");
  if (slot) slot.scrollIntoView({ behavior: "smooth", block: "start" });
}
function stampQuestionTime() {
  if (!MOCK) return;
  const now = Date.now();
  MOCK.perQ[MOCK.idx] = (MOCK.perQ[MOCK.idx] || 0) + Math.round((now - MOCK.qSince) / 1000);
  MOCK.qSince = now;
}
function renderMockRun() {
  const slot = document.getElementById("mkSlot");
  if (!slot || !MOCK) return;
  const q = MOCK.qs[MOCK.idx];
  const answered = Object.values(MOCK.answers).filter(v => v != null && v !== "").length;
  let html = `<div class="qcard"><div class="mock-head">
      <div><b>${esc(MOCK.title || "Mock test")}</b> <span class="muted small">· ${answered}/${MOCK.qs.length} answered</span></div>
      <span class="timer ${MOCK.left <= 60 ? "low" : ""}" id="mkTimer">${fmtTime(Math.max(0, MOCK.left))}</span></div>
    <div class="palette">${MOCK.qs.map((_, i) =>
      `<button data-pal="${i}" class="${MOCK.answers[i] != null && MOCK.answers[i] !== "" ? "answered" : ""} ${i === MOCK.idx ? "current" : ""}">${i + 1}</button>`).join("")}</div>
    <p class="muted small" style="font-weight:650">Question ${MOCK.idx + 1} of ${MOCK.qs.length}</p>
    ${tags(q)}<div class="qtext">${esc(qText(q))}</div>${diagramHtml(q)}`;
  if (q.type === "MCQ") {
    html += qOptions(q).map((o, i) =>
      `<button class="opt ${MOCK.answers[MOCK.idx] === i ? "sel" : ""}" data-mopt="${i}"><span class="letter">${"ABCD"[i]}</span><span>${esc(o)}</span></button>`).join("");
  } else {
    html += `<input type="number" step="any" id="mkNat" placeholder="Numeric answer" value="${MOCK.answers[MOCK.idx] != null ? esc(MOCK.answers[MOCK.idx]) : ""}">`;
  }
  html += `<div class="qactions">
      <button class="btn secondary" id="mkPrev" ${MOCK.idx === 0 ? "disabled" : ""}>← Prev</button>
      <button class="btn secondary" id="mkNext" ${MOCK.idx === MOCK.qs.length - 1 ? "disabled" : ""}>Next →</button>
      <button class="btn" id="mkSubmit" style="margin-left:auto">Submit test</button></div></div>`;
  slot.innerHTML = html;
  const qmeta = slot.querySelector(".qmeta");
  if (q.question_hi && qmeta) {
    const wrap = document.createElement("span");
    wrap.innerHTML = qLangToggleHtml(q);
    qmeta.appendChild(wrap.firstChild);
    wireQLangToggle(slot, q, () => { saveMockAnswer(); renderMockRun(); });
  }
  slot.querySelectorAll("[data-pal]").forEach(b => b.onclick = () => {
    saveMockAnswer(); stampQuestionTime(); MOCK.idx = parseInt(b.dataset.pal, 10); renderMockRun();
  });
  slot.querySelectorAll("[data-mopt]").forEach(b => b.onclick = () => {
    MOCK.answers[MOCK.idx] = parseInt(b.dataset.mopt, 10); renderMockRun();
  });
  const prev = document.getElementById("mkPrev"), next = document.getElementById("mkNext");
  if (prev) prev.onclick = () => { saveMockAnswer(); stampQuestionTime(); MOCK.idx -= 1; renderMockRun(); };
  if (next) next.onclick = () => { saveMockAnswer(); stampQuestionTime(); MOCK.idx += 1; renderMockRun(); };
  document.getElementById("mkSubmit").onclick = () => {
    saveMockAnswer();
    const left = MOCK.qs.length - Object.values(MOCK.answers).filter(v => v != null && v !== "").length;
    if (left > 0 && !confirm(trText(`${left} question(s) unanswered. Submit anyway?`))) return;
    submitMock(false);
  };
  if (MOCK.timer) clearInterval(MOCK.timer);
  MOCK.timer = setInterval(() => {
    if (!MOCK) return;
    MOCK.left -= 1;
    const t = document.getElementById("mkTimer");
    if (t) {
      t.textContent = fmtTime(Math.max(0, MOCK.left));
      t.classList.toggle("low", MOCK.left <= 60);
    }
    if (MOCK.left <= 0) { clearInterval(MOCK.timer); submitMock(true); }
  }, 1000);
}
function saveMockAnswer() {
  if (!MOCK) return;
  const nat = document.getElementById("mkNat");
  if (nat) MOCK.answers[MOCK.idx] = nat.value === "" ? null : parseFloat(nat.value);
}
async function submitMock(auto) {
  if (!MOCK) return;
  MOCK.submitting = true;
  saveMockAnswer();
  if (MOCK.timer) clearInterval(MOCK.timer);
  stampQuestionTime();
  const items = MOCK.qs.map((q, i) => ({
    question_id: q.id,
    chosen: MOCK.answers[i] != null ? MOCK.answers[i] : null,
    seconds: MOCK.perQ[i] || 0 }));
  const meta = { kind: MOCK.kind, title: MOCK.title, session_id: MOCK.sessionId,
                 seconds_taken: Math.round((Date.now() - MOCK.startedAt) / 1000) };
  const slot = document.getElementById("mkSlot");
  slot.innerHTML = `<div class="skel"></div>`;
  try {
    const r = await api("/api/mock/submit", { method: "POST",
      body: JSON.stringify(Object.assign({ items }, meta)) });
    track("mock_submitted", { kind: meta.kind, total: r.total,
                              score_pct: r.total ? Math.round(100 * r.score / r.total) : 0 });
    MOCK = null;
    const pct = r.total ? Math.round(100 * r.score / r.total) : 0;
    slot.innerHTML = `<div class="card score-hero">
      <p class="eyebrow">${auto ? "Time up" : "Mock complete"}</p>
      <div class="big">${r.score}<span class="muted" style="font-size:1.6rem"> / ${r.total}</span></div>
      <h3>${pct}% — ${pct >= 70 ? "strong paper. Keep the streak." : pct >= 40 ? "solid base. The review below is where marks hide." : "tough paper. Every miss is now scheduled for revision."}</h3>
      <p class="muted">Wrong answers joined your revision schedule and
      <a href="#/mistakes">Mistakes notebook</a>.</p>
      <div class="qactions" style="justify-content:center">
        <a class="btn" href="#/revision">Revise now</a>
        <a class="btn secondary" href="#/stats">See stats</a></div></div>
      ${analysisHtml(r.analysis)}
      <h2>Review with solutions</h2>`;
    r.review.forEach(item => {
      const card = practiceCard(item.question, { showBookmark: true });
      const fb = document.createElement("div");
      fb.className = "feedback " + (item.correct ? "ok" : "no");
      fb.textContent = item.correct ? "You got this right."
        : "Your answer: " + (item.chosen == null ? "(skipped)"
            : item.question.type === "MCQ" ? "ABCD"[item.chosen] : item.chosen) + " — see the solution.";
      card.appendChild(fb);
      slot.appendChild(card);
    });
    slot.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) { slot.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
}


/* ---------------- Score analysis rendering ---------------- */
function analysisHtml(a) {
  if (!a) return "";
  const bars = rows => rows.map(r => `
    <div class="bar-row"><span><b>${esc(r.chapter || r.subject)}</b>
      <span class="muted small">${esc(r.chapter ? r.subject + " · " : "")}${esc(r.exam || "")}</span></span>
    <span class="muted small">${r.correct}/${r.total} · <b>${r.accuracy}%</b>${r.seconds ? ` · ${r.seconds}s` : ""}</span>
    <div class="bar-track"><div class="bar-fill ${r.accuracy < 50 ? "low" : ""}" style="width:${r.accuracy}%"></div></div></div>`).join("");
  let html = `<h2>Score analysis</h2><div class="grid cols3" style="margin-bottom:1rem">
    <div class="card"><div class="stat-num">${a.seconds_taken != null ? fmtTime(a.seconds_taken) : "—"}</div>
      <div class="stat-label">total time taken</div></div>
    <div class="card"><div class="stat-num">${a.avg_seconds_per_question != null ? a.avg_seconds_per_question + "s" : "—"}</div>
      <div class="stat-label">average per question</div></div>
    <div class="card"><div class="stat-num">${a.weak_chapters.length}</div>
      <div class="stat-label">chapter(s) to work on</div></div></div>`;
  if (a.by_subject.length) html += `<div class="card"><h3 style="margin-top:0">By subject</h3>${bars(a.by_subject)}</div>`;
  if (a.by_chapter.length) html += `<div class="card" style="margin-top:1rem"><h3 style="margin-top:0">By chapter — weakest first</h3>${bars(a.by_chapter)}
    ${a.weak_chapters.length ? `<p class="small muted" style="margin:.7rem 0 0">Weakest: <b>${esc(a.weak_chapters[0].chapter)}</b> —
      <a href="#/chapter/${a.weak_chapters[0].topic_id}">practise this chapter →</a></p>` : ""}</div>`;
  if (a.by_difficulty.length) {
    const names = { 1: "Easy", 2: "Medium", 3: "Hard" };
    html += `<div class="card" style="margin-top:1rem"><h3 style="margin-top:0">By difficulty</h3>` +
      a.by_difficulty.map(r => `<div class="bar-row"><span><b>${names[r.difficulty]}</b></span>
        <span class="muted small">${r.correct}/${r.total} · <b>${r.accuracy}%</b></span>
        <div class="bar-track"><div class="bar-fill ${r.accuracy < 50 ? "low" : ""}" style="width:${r.accuracy}%"></div></div></div>`).join("") + `</div>`;
  }
  return html;
}

/* ---------------- Custom test builder ---------------- */
function renderCustomBuilder(exams) {
  const body = document.getElementById("testBody");
  body.innerHTML = `
    <p class="muted">Your test, your rules — pick chapters, difficulty, question count and time.
    ${earlyAccess() || USER.plan !== "free" ? "Unlimited custom tests, up to 100 questions." : "2 custom tests a day, up to 15 questions."}</p>
    <div class="card">
      <div class="toolbar">
        <div><label class="flabel">Exam</label><select id="ctExam">${examOptionsHtml()}</select></div>
        <div><label class="flabel">Subject</label><select id="ctSubject"><option value="">All subjects</option></select></div>
        <div><label class="flabel">Questions</label><select id="ctCount">
          <option>5</option><option>10</option><option selected>15</option>
          ${(USER.plan !== "free" || earlyAccess()) ? "<option>25</option><option>50</option><option>100</option>" : ""}</select></div>
        <div><label class="flabel">Time (minutes)</label><select id="ctMinutes">
          <option value="0">Auto (2 min/Q)</option><option>10</option><option>15</option>
          <option>30</option><option>60</option><option>120</option><option>180</option></select></div>
      </div>
      <label class="flabel">Difficulty</label>
      <div id="ctDiff">
        <button class="chip sel" data-diff="">Mixed</button>
        <button class="chip" data-diff="1">Easy only</button>
        <button class="chip" data-diff="2">Medium only</button>
        <button class="chip" data-diff="3">Hard only</button>
      </div>
      <label class="flabel">Chapters <span class="muted">(none selected = all chapters of the subject)</span></label>
      <div id="ctChapters" class="check-grid"></div>
      <div class="qactions"><button class="btn big" id="ctStart">Start custom test</button></div>
      <div id="ctMsg"></div>
    </div>`;
  const exSel = document.getElementById("ctExam");
  const suSel = document.getElementById("ctSubject");
  let difficulty = "";
  document.querySelectorAll("#ctDiff [data-diff]").forEach(b => b.onclick = () => {
    difficulty = b.dataset.diff;
    document.querySelectorAll("#ctDiff .chip").forEach(c => c.classList.toggle("sel", c === b));
  });
  function fillChapters() {
    const ex = exams.find(e => e.id == exSel.value);
    if (!ex) { document.getElementById("ctChapters").innerHTML = ""; return; }
    const subjects = suSel.value ? ex.subjects.filter(s => s.id == suSel.value) : ex.subjects;
    document.getElementById("ctChapters").innerHTML = subjects.map(s =>
      `<div class="check-group"><b>${esc(s.name)}</b>` + s.topics.map(t =>
        `<label class="check-item"><input type="checkbox" value="${t.id}">
         <span>${esc(t.name)} <span class="muted">(${t.questions})</span></span></label>`).join("") + `</div>`).join("");
  }
  function fillSubjects() {
    const ex = exams.find(e => e.id == exSel.value);
    suSel.innerHTML = `<option value="">All subjects</option>` +
      (ex ? ex.subjects.map(s => `<option value="${s.id}">${esc(s.name)} (${s.questions})</option>`).join("") : "");
    fillChapters();
  }
  exSel.onchange = fillSubjects; suSel.onchange = fillChapters;
  fillSubjects();
  document.getElementById("ctStart").onclick = async () => {
    const topicIds = [...document.querySelectorAll("#ctChapters input:checked")]
      .map(i => parseInt(i.value, 10));
    const bodyObj = {
      exam_id: parseInt(exSel.value, 10),
      count: parseInt(document.getElementById("ctCount").value, 10),
      minutes: parseInt(document.getElementById("ctMinutes").value, 10),
      topic_ids: topicIds,
    };
    if (suSel.value) bodyObj.subject_id = parseInt(suSel.value, 10);
    if (difficulty) bodyObj.difficulty = parseInt(difficulty, 10);
    try {
      const r = await api("/api/custom-test", { method: "POST", body: JSON.stringify(bodyObj) });
      const ex = exams.find(e => e.id == exSel.value);
      startTest(r.questions, r.total_seconds, "custom",
                `Custom test · ${ex ? ex.code : ""}${topicIds.length ? ` · ${topicIds.length} chapter(s)` : ""}`, r.session_id);
    } catch (e) {
      document.getElementById("ctMsg").innerHTML =
        `<div class="notice">${esc(e.message)}</div>`;
    }
  };
}

/* ---------------- Chapters ---------------- */
let CH = { exam: null };
async function viewChapters() {
  $app.innerHTML = `<h1>Chapter-wise PYQs</h1><div class="skel"></div>`;
  const exams = await loadExams();
  if (!CH.exam || !exams.some(e => e.id == CH.exam && e.questions > 0))
    CH.exam = (availableExams()[0] || exams[0] || {}).id;
  const data = await api("/api/chapters?exam_id=" + CH.exam);
  const exam = data.exams[0] || { subjects: [] };
  let html = `<p class="eyebrow">Subject → chapter → practice</p><h1>Chapter-wise PYQs</h1>
    <p class="muted">Real question counts per chapter${USER ? ", with your progress on each" : ""}.
    Pick a chapter and practise its PYQs one by one — solution after you answer.</p>
    <div>${examChipsHtml({ attr: "data-chexam", value: e => e.id,
      selected: e => e.id == CH.exam })}</div>`;
  exam.subjects.forEach((s, si) => {
    const attempted = s.chapters.reduce((a, c) => a + c.attempted, 0);
    html += `<div class="card chapter-subject">
      <button class="subject-head" data-subj="${si}" aria-expanded="${si === 0}">
        <span><b>${esc(s.name)}</b> <span class="muted small">${s.chapters.length} chapters · ${s.questions} PYQs${USER && attempted ? ` · ${attempted} attempted` : ""}</span></span>
        <span class="chev">${si === 0 ? "▾" : "▸"}</span></button>
      <div class="chapter-list" ${si === 0 ? "" : "hidden"}>` +
      s.chapters.map(c => `<div class="chapter-row">
        <div class="chapter-main"><b>${esc(c.name)}</b>
          <span class="muted small">${c.questions} PYQ${c.questions === 1 ? "" : "s"} · ${c.easy} easy · ${c.hard} hard${USER && c.attempted ? ` · ${c.correct}/${c.attempted} correct so far` : ""}</span>
          ${USER ? `<div class="progressbar slim"><div style="width:${c.progress}%"></div></div>` : ""}
        </div>
        <a class="btn small" href="#/chapter/${c.id}">Practise</a></div>`).join("") +
      `</div></div>`;
  });
  $app.innerHTML = html;
  document.querySelectorAll("[data-chexam]").forEach(b => b.onclick = () => {
    CH.exam = parseInt(b.dataset.chexam, 10); viewChapters();
  });
  document.querySelectorAll("[data-subj]").forEach(b => b.onclick = () => {
    const list = b.parentElement.querySelector(".chapter-list");
    const open = list.hidden;
    list.hidden = !open;
    b.setAttribute("aria-expanded", open);
    b.querySelector(".chev").textContent = open ? "▾" : "▸";
  });
}

let CHP = null;
async function viewChapterPractice(topicId) {
  $app.innerHTML = `<h1>Chapter practice</h1><div class="skel"></div>`;
  let data;
  try { data = await api(`/api/chapters/${topicId}/questions`); }
  catch (e) { $app.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  CHP = { qs: data.questions, idx: 0, done: 0, correct: 0, meta: data.chapter };
  track("exam_practice_start", { exam: data.chapter.exam,
                                 subject: data.chapter.subject });
  // Start at the first unattempted question when logged in.
  const first = CHP.qs.findIndex(q => !q.attempted);
  if (first > 0) CHP.idx = first;
  $app.innerHTML = `<p class="eyebrow">${esc(data.chapter.exam)} · ${esc(data.chapter.subject)}</p>
    <h1>${esc(data.chapter.chapter)}</h1>
    <p class="muted">${data.count} PYQs in this chapter. One at a time, instant solution after you answer.
    ${USER ? "Attempts feed your revision schedule and stats." : '<a href="#/register">Create a free account</a> to save progress.'}</p>
    <div class="toolbar" style="margin-bottom:1rem">
      <div class="shrink"><button class="chip sel" data-order="year">Newest first</button>
      <button class="chip" data-order="random">Shuffle</button></div>
      <div class="shrink"><select id="chpDiff"><option value="">All difficulties</option>
        <option value="1">Easy</option><option value="2">Medium</option><option value="3">Hard</option></select></div>
      <div class="shrink"><a class="btn secondary small" href="#/chapters">← All chapters</a></div>
    </div>
    <div class="progressbar" style="margin-bottom:.6rem"><div id="chpBar"></div></div>
    <p class="muted small" id="chpCount" style="font-weight:650"></p>
    <div id="chpSlot"></div><div id="chpFoot"></div>`;
  async function reload(order, diff) {
    const p = new URLSearchParams();
    if (order) p.set("order", order);
    if (diff) p.set("difficulty", diff);
    const d = await api(`/api/chapters/${topicId}/questions?` + p.toString());
    CHP.qs = d.questions; CHP.idx = 0; CHP.done = 0; CHP.correct = 0;
    renderChapterStep();
  }
  document.querySelectorAll("[data-order]").forEach(b => b.onclick = () => {
    document.querySelectorAll("[data-order]").forEach(c => c.classList.toggle("sel", c === b));
    reload(b.dataset.order, document.getElementById("chpDiff").value);
  });
  document.getElementById("chpDiff").onchange = e =>
    reload(document.querySelector("[data-order].sel").dataset.order, e.target.value);
  renderChapterStep();
}
function renderChapterStep() {
  const slot = document.getElementById("chpSlot");
  const foot = document.getElementById("chpFoot");
  if (!slot || !CHP) return;
  const bar = document.getElementById("chpBar");
  const count = document.getElementById("chpCount");
  if (!CHP.qs.length) {
    slot.innerHTML = emptyState("layers", "No questions at this difficulty",
      "Try another difficulty level for this chapter.", "#/chapters", "Back to chapters");
    count.textContent = ""; bar.style.width = "0%"; return;
  }
  if (CHP.idx >= CHP.qs.length) {
    bar.style.width = "100%"; count.textContent = "Chapter complete";
    slot.innerHTML = `<div class="card score-hero">
      <div class="stat-ico" style="margin:0 auto .7rem">${ICONS.check}</div>
      <div class="big">${CHP.correct}/${CHP.done}</div>
      <h3>${esc(CHP.meta.chapter)} — session done</h3>
      <p class="muted">Wrong answers are in your Mistakes notebook and revision schedule.</p>
      <div class="qactions" style="justify-content:center">
        <a class="btn" href="#/chapters">Next chapter</a>
        <a class="btn secondary" href="#/mistakes">Review mistakes</a></div></div>`;
    foot.innerHTML = ""; return;
  }
  const q = CHP.qs[CHP.idx];
  bar.style.width = Math.round(100 * CHP.idx / CHP.qs.length) + "%";
  count.textContent = `Question ${CHP.idx + 1} of ${CHP.qs.length}` +
    (q.attempted ? ` · attempted before (${q.last_correct ? "correct" : "wrong"})` : "");
  slot.innerHTML = "";
  slot.appendChild(practiceCard(q, {
    showBookmark: !!USER, demo: !USER,
    onAttempt: r => {
      CHP.done += 1; if (r.correct) CHP.correct += 1;
      foot.innerHTML = `<button class="btn" id="chpNext">${CHP.idx === CHP.qs.length - 1 ? "Finish chapter" : "Next question →"}</button>`;
      document.getElementById("chpNext").onclick = () => {
        CHP.idx += 1; foot.innerHTML = ""; renderChapterStep();
        window.scrollTo({ top: 0, behavior: "smooth" });
      };
    },
  }));
  foot.innerHTML = `<div class="qactions">
    <button class="btn ghost small" id="chpPrev" ${CHP.idx === 0 ? "disabled" : ""}>← Prev</button>
    <button class="btn ghost small" id="chpSkip">Skip →</button></div>`;
  document.getElementById("chpPrev").onclick = () => { CHP.idx -= 1; renderChapterStep(); };
  document.getElementById("chpSkip").onclick = () => { CHP.idx += 1; foot.innerHTML = ""; renderChapterStep(); };
}

/* ---------------- Daily challenge + goal ---------------- */
async function viewDaily() {
  if (!USER) { needLogin("Daily challenge", "A fresh 10-question challenge every day, a goal you set, and a streak to protect."); return; }
  $app.innerHTML = `<h1>Daily Challenge</h1><div class="skel"></div>`;
  const [d, exams] = await Promise.all([api("/api/daily"), loadExams()]);
  if (!d.challenge.completed) track("daily_challenge_start");
  const pct = Math.min(100, Math.round(100 * d.done_today / d.goal));
  const remaining = d.challenge.questions.filter(q => !d.challenge.attempted_ids.includes(q.id));
  let html = `<p class="eyebrow">${new Date().toLocaleDateString(currentLang === "hi" ? "hi-IN" : "en-IN", { weekday: "long", day: "numeric", month: "long" })}</p>
    <h1>Daily Challenge</h1>
    <div class="grid cols3">
      <div class="card"><div class="stat-ico amber">${ICONS.flame}</div>
        <div class="stat-num">${d.streak}</div><div class="stat-label">day streak</div></div>
      <div class="card"><div class="stat-ico">${ICONS.target}</div>
        <div class="stat-num">${d.done_today}/${d.goal}</div>
        <div class="stat-label">questions today ${d.goal_met ? "· goal smashed 🎉" : ""}</div>
        <div class="progressbar slim" style="margin-top:.5rem"><div style="width:${pct}%"></div></div></div>
      <div class="card"><div class="stat-ico">${ICONS.calendar}</div>
        <div class="stat-num">${d.challenge.attempted_ids.length}/${d.challenge.total}</div>
        <div class="stat-label">today's challenge · ${d.challenge.correct} correct</div></div>
    </div>
    <div class="card" style="margin-top:1rem"><h3 style="margin-top:0">Your daily settings</h3>
      <div class="toolbar">
        <div><label class="flabel">Daily goal (questions/day)</label>
          <select id="goalSel">${[5, 10, 15, 20, 30, 50, 75, 100].map(n =>
            `<option ${n === d.goal ? "selected" : ""}>${n}</option>`).join("")}</select></div>
        <div><label class="flabel">Target exam (for challenge questions)</label>
          <select id="goalExam">${examOptionsHtml({ allLabel: "All exams mixed" })}</select></div>
        <div class="shrink"><button class="btn" id="goalSave">Save</button></div>
      </div><p class="small muted" style="margin:.6rem 0 0">Changing the target exam applies from tomorrow's challenge.</p></div>
    <h2>Today's 10 questions</h2>`;
  if (d.challenge.completed) {
    html += `<div class="card score-hero"><div class="big">${d.challenge.correct}/${d.challenge.total}</div>
      <h3>Challenge complete for today</h3>
      <p class="muted">Come back tomorrow for a fresh set. Meanwhile, your
      <a href="#/revision">revision queue</a> and <a href="#/chapters">chapters</a> are waiting.</p></div>`;
  } else {
    html += `<p class="muted">${remaining.length} to go. Answer each one — solutions appear instantly,
      and every attempt counts toward your daily goal.</p><div id="dailySlot"></div>`;
  }
  $app.innerHTML = html;
  document.getElementById("goalSave").onclick = async () => {
    try {
      await api("/api/goal", { method: "POST", body: JSON.stringify({
        daily_goal: parseInt(document.getElementById("goalSel").value, 10),
        target_exam_id: document.getElementById("goalExam").value
          ? parseInt(document.getElementById("goalExam").value, 10) : null }) });
      toast("Daily settings saved.");
      viewDaily();
    } catch (e) { toast(e.message); }
  };
  const slot = document.getElementById("dailySlot");
  if (slot) {
    let idx = 0;
    const renderStep = () => {
      if (idx >= remaining.length) { viewDaily(); return; }
      slot.innerHTML = `<p class="muted small" style="font-weight:650">Challenge question ${d.challenge.attempted_ids.length + idx + 1} of ${d.challenge.total}</p>`;
      slot.appendChild(practiceCard(remaining[idx], {
        showBookmark: true,
        onAttempt: (res) => {
          const head = document.querySelectorAll(".stat-num")[2];
          if (head) head.textContent = `${d.challenge.attempted_ids.length + idx + 1}/${d.challenge.total}`;
          const foot = document.createElement("div");
          foot.innerHTML = `<button class="btn">${idx === remaining.length - 1 ? "Finish challenge" : "Next question →"}</button>`;
          foot.querySelector("button").onclick = () => { idx += 1; renderStep(); window.scrollTo({ top: 0, behavior: "smooth" }); };
          slot.appendChild(foot);
        },
      }));
    };
    renderStep();
  }
}

/* ---------------- Notebooks ---------------- */
async function viewNotebooks() {
  if (!USER) { needLogin("Notebooks", "Save questions into your own notebooks — Weak Topics, Last Week Revision, anything."); return; }
  $app.innerHTML = `<h1>Notebooks</h1><div class="skel"></div>`;
  const [r, bm] = await Promise.all([api("/api/notebooks"), api("/api/bookmarks")]);
  let html = `<p class="eyebrow">Your saved questions, organised</p><h1>Notebooks</h1>
    <div class="card"><div class="toolbar">
      <div style="flex:2"><label class="flabel">New notebook</label>
        <input type="text" id="nbName" placeholder="e.g. Weak Topics, Formula-heavy, Last Week Revision"></div>
      <div class="shrink"><button class="btn" id="nbCreate">Create notebook</button></div>
    </div></div>`;
  if (!r.notebooks.length) {
    html += `<div style="margin-top:1rem">${emptyState("notebook", "No notebooks yet",
      "Create one above, then use the + Notebook button on any question to save it there.", null, null)}</div>`;
  } else {
    html += `<div class="grid cols3" style="margin-top:1rem">` + r.notebooks.map(n => `
      <div class="card hoverable notebook-card">
        <div class="stat-ico">${ICONS.notebook}</div>
        <h3 style="margin:.2rem 0"><a data-no-i18n href="#/notebook/${n.id}">${esc(n.name)}</a></h3>
        <p class="muted small">${n.questions} question(s)</p>
        <div class="qactions">
          <a class="btn small" href="#/notebook/${n.id}">Open</a>
          <button class="btn ghost small" data-rename="${n.id}">Rename</button>
          <button class="btn ghost small" data-delete="${n.id}">Delete</button>
        </div></div>`).join("") + `</div>`;
  }
  html += `<h2>All bookmarks (${bm.questions.length})</h2>
    <p class="muted">Everything you starred, across notebooks.</p><div id="bmSlot"></div>`;
  $app.innerHTML = html;
  const bmSlot = document.getElementById("bmSlot");
  if (!bm.questions.length) {
    bmSlot.innerHTML = emptyState("star", "Nothing bookmarked yet",
      "Tap the ☆ on any question and it will wait for you here.", "#/library", "Browse questions");
  } else {
    bm.questions.forEach(q => bmSlot.appendChild(practiceCard(q, {
      showBookmark: true, onBookmark: () => viewNotebooks() })));
  }
  document.getElementById("nbCreate").onclick = async () => {
    const name = document.getElementById("nbName").value.trim();
    if (!name) { toast("Give the notebook a name first."); return; }
    try {
      await api("/api/notebooks", { method: "POST", body: JSON.stringify({ name }) });
      toast("Notebook created."); viewNotebooks();
    } catch (e) { toast(e.message); }
  };
  document.querySelectorAll("[data-rename]").forEach(b => b.onclick = async () => {
    const name = prompt(trText("New notebook name:"));
    if (!name || !name.trim()) return;
    try {
      await api(`/api/notebooks/${b.dataset.rename}`, { method: "PATCH",
        body: JSON.stringify({ name: name.trim() }) });
      viewNotebooks();
    } catch (e) { toast(e.message); }
  });
  document.querySelectorAll("[data-delete]").forEach(b => b.onclick = async () => {
    if (!confirm(trText("Delete this notebook? The questions stay in your bookmarks."))) return;
    try {
      await api(`/api/notebooks/${b.dataset.delete}`, { method: "DELETE" });
      toast("Notebook deleted."); viewNotebooks();
    } catch (e) { toast(e.message); }
  });
}

async function viewNotebookDetail(id) {
  if (!USER) { needLogin("Notebooks"); return; }
  $app.innerHTML = `<h1>Notebook</h1><div class="skel"></div>`;
  let r;
  try { r = await api(`/api/notebooks/${id}`); }
  catch (e) { $app.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  $app.innerHTML = `<p class="eyebrow">Notebook</p><h1 data-no-i18n>${esc(r.notebook.name)}</h1>
    <p class="muted">${r.questions.length} question(s).
    <a href="#/notebooks">← All notebooks</a></p>`;
  if (!r.questions.length) {
    $app.innerHTML += emptyState("notebook", "This notebook is empty",
      "Use the + Notebook button on any question in the library, chapters or revision to add it here.",
      "#/library", "Browse questions");
    return;
  }
  r.questions.forEach(q => {
    const card = practiceCard(q, { showBookmark: true });
    const foot = document.createElement("div");
    foot.className = "qactions";
    foot.innerHTML = `<button class="btn ghost small">Remove from notebook</button>`;
    foot.querySelector("button").onclick = async () => {
      try {
        await api(`/api/notebooks/${id}/questions/${q.id}`, { method: "DELETE" });
        toast("Removed from notebook."); viewNotebookDetail(id);
      } catch (e) { toast(e.message); }
    };
    card.appendChild(foot);
    $app.appendChild(card);
  });
}

/* ---------------- Flashcards ---------------- */
/* Premium colour deck: every subject gets its own deterministic gradient
   (stable string hash -> palette), so a subject always wears the same
   colour in its filter chip, card front, progress bar and shuffle button.
   Front = rich gradient with the question; back = tinted surface with the
   answer, readable in light and dark mode. */
const FC_PALETTE = [
  ["#0e8a68", "#075c44"], /* emerald */
  ["#d97706", "#92400e"], /* amber */
  ["#e11d63", "#9f1239"], /* rose */
  ["#0e7490", "#164e63"], /* deep teal */
  ["#a21c5e", "#701a45"], /* berry */
  ["#4d7c0f", "#365314"], /* olive */
  ["#c2410c", "#7c2d12"], /* terracotta */
  ["#0f766e", "#134e4a"], /* teal green */
  ["#b91c1c", "#7f1d1d"], /* wine */
  ["#a16207", "#713f12"], /* mustard gold */
  ["#be185d", "#831843"], /* pink */
  ["#15803d", "#14532d"], /* green */
];
function fcVars(subject) {
  const s = String(subject || "");
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  const pair = FC_PALETTE[Math.abs(h) % FC_PALETTE.length];
  return `--fc-a:${pair[0]};--fc-b:${pair[1]}`;
}
let FC = { cards: [], idx: 0, flipped: false, exam: "", subject: "", prevPct: 0 };
async function viewFlashcards() {
  $app.innerHTML = `<h1>Formula Flashcards</h1><div class="skel"></div>`;
  const exams = await loadExams();
  const p = new URLSearchParams();
  if (FC.exam) p.set("exam", FC.exam);
  if (FC.subject) p.set("subject", FC.subject);
  const r = await api("/api/flashcards?" + p.toString());
  FC.cards = r.cards;
  if (FC.idx >= FC.cards.length) FC.idx = 0;
  FC.prevPct = 0;
  const subjects = FC.exam
    ? r.subjects.filter(s => s.exam === FC.exam).map(s => s.subject)
    : [...new Set(r.subjects.map(s => s.subject))].sort();
  const knownCount = FC.cards.filter(c => c.known).length;
  $app.innerHTML = `<p class="eyebrow">Flip · recall · mark</p><h1>Formula Flashcards</h1>
    <p class="muted">${r.total || r.count} topic flashcards in the bank · ${r.count} in this deck${USER ? ` · ${knownCount} marked known` : ""}.
    Read the front, recall the formula, flip to check.</p>
    ${r.capped ? `<div class="notice">Showing ${r.count} of ${r.matching} cards in this deck. <a href="#/register">Create a free account</a> to unlock every flashcard.</div>` : ""}
    <div class="fc-layout">
      <aside class="card fc-filters">
        <h3 class="fc-filter-title">Filter by exam</h3>
        <div><div class="cat-row"><span class="cat-label">All</span><button class="chip ${!FC.exam ? "sel" : ""}" data-fcexam="">All exams</button></div>${examChipsHtml({
          attr: "data-fcexam", value: e => e.code, selected: e => FC.exam === e.code,
          isAvailable: e => r.subjects.some(s2 => s2.exam === e.code),
          label: e => esc(e.code) })}</div>
        <h3 class="fc-filter-title">Filter by subject</h3>
        <div class="fc-subject-row">
          <button class="chip fc-chip ${!FC.subject ? "sel" : ""}" data-fcsubj=""
            style="--fc-a:#0e8a68;--fc-b:#075c44"><span class="fc-dot"></span>All subjects</button>${subjects.map(s =>
          `<button class="chip fc-chip ${FC.subject === s ? "sel" : ""}" data-fcsubj="${esc(s)}"
            style="${fcVars(s)}"><span class="fc-dot"></span><span data-no-i18n>${esc(s)}</span></button>`).join("")}
        </div>
      </aside>
      <section class="fc-deck"><div id="fcSlot"></div></section>
    </div>`;
  const refilter = async () => {
    await viewFlashcards();
    /* On mobile the deck sits above the filters; bring it back into view. */
    if (window.innerWidth < 980) {
      const slot = document.getElementById("fcSlot");
      if (slot) slot.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };
  document.querySelectorAll("[data-fcexam]").forEach(b => b.onclick = () => {
    FC.exam = b.dataset.fcexam; FC.subject = ""; FC.idx = 0; refilter();
  });
  document.querySelectorAll("[data-fcsubj]").forEach(b => b.onclick = () => {
    FC.subject = b.dataset.fcsubj; FC.idx = 0; refilter();
  });
  renderFlashcard();
}
function renderFlashcard(dir) {
  const slot = document.getElementById("fcSlot");
  if (!slot) return;
  if (!FC.cards.length) {
    slot.innerHTML = emptyState("cards", "No cards in this deck yet",
      "Try another exam or subject — decks grow with the question bank.", null, null);
    return;
  }
  const c = FC.cards[FC.idx];
  FC.flipped = false;
  const total = FC.cards.length;
  const pct = Math.round(((FC.idx + 1) / total) * 100);
  const knownN = FC.cards.filter(x => x.known === true).length;
  const learnN = FC.cards.filter(x => x.known === false).length;
  const status = c.known === true
    ? `<span class="fc-status is-known">✓ known</span>`
    : c.known === false ? `<span class="fc-status">still learning</span>` : "";
  const tags = `<span class="tag fc-tag">${esc(c.exam)}</span>
    <span class="tag fc-tag">${esc(c.subject)}</span>${c.topic
      ? `<span class="tag fc-tag">${esc(c.topic)}</span>` : ""}${status}`;
  slot.innerHTML = `
  <div class="fc-stage${dir ? " fc-in-" + dir : ""}" style="${fcVars(c.subject)}">
    <div class="fc-meta">
      <span class="fc-counter">Card ${FC.idx + 1} of ${total}</span>
      ${(USER || knownN || learnN) ? `<span class="fc-score">
        <span class="fc-score-know">✓ ${knownN} <span>known</span></span>
        <span class="fc-score-learn">↻ ${learnN} <span>still learning</span></span>
      </span>` : ""}
    </div>
    <div class="fc-progress" role="progressbar" aria-label="Deck progress"
      aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${FC.idx + 1}">
      <div id="fcProgressFill" style="width:${FC.prevPct}%"></div>
    </div>
    <div class="flashcard" id="fcCard" role="button" tabindex="0"
      aria-label="Flashcard, activate to flip" aria-pressed="false">
      <div class="fc-inner">
        <div class="fc-face fc-front">
          <div class="fc-face-top">${tags}</div>
          <p class="fc-side-label">Question</p>
          <span class="tag fc-title">${esc(c.title)}</span>
          <div class="fc-text">${esc(c.front)}</div>
          <span class="fc-hint"><span aria-hidden="true">↻</span> <span>Tap to flip</span></span>
        </div>
        <div class="fc-face fc-back">
          <div class="fc-face-top">${tags}</div>
          <p class="fc-side-label">Answer</p>
          <span class="tag fc-title">${esc(c.title)}</span>
          <div class="fc-text back">${esc(c.back)}</div>
          <span class="fc-hint"><span aria-hidden="true">↻</span> <span>Tap to flip back</span></span>
        </div>
      </div>
    </div>
    <div class="fc-controls">
      <button class="btn secondary fc-nav" id="fcPrev" aria-label="Previous card">← Prev</button>
      <button class="btn fc-shuffle" id="fcShuffle">${ICONS.refresh}<span>Shuffle deck</span></button>
      <button class="btn secondary fc-nav" id="fcNext" aria-label="Next card">Next →</button>
    </div>
    <div class="fc-mark">
      <button class="btn fc-know" id="fcKnow">✓ <span>Know</span></button>
      <button class="btn fc-dont" id="fcLearn">✕ <span>Don't know</span></button>
    </div>
    ${USER ? "" : `<p class="small muted fc-guest-note"><a href="#/register">Create a free account</a> to track which formulas you know.</p>`}
    <p class="fc-keys"><span>Swipe or tap the card</span><span class="fc-keys-kbd"> · <span>Space to flip · arrow keys to move</span></span></p>
  </div>`;
  FC.prevPct = pct;
  requestAnimationFrame(() => {
    const fill = document.getElementById("fcProgressFill");
    if (fill) fill.style.width = pct + "%";
  });
  const card = document.getElementById("fcCard");
  const flip = () => {
    FC.flipped = !FC.flipped;
    card.classList.toggle("flipped", FC.flipped);
    card.setAttribute("aria-pressed", String(FC.flipped));
  };
  const go = step => {
    FC.idx = (FC.idx + step + FC.cards.length) % FC.cards.length;
    renderFlashcard(step > 0 ? "next" : "prev");
  };
  /* Tap flips; a horizontal swipe moves to the next / previous card,
     with the card following the finger (vertical scroll stays native). */
  let drag = null, suppressClick = false;
  card.addEventListener("pointerdown", e => {
    drag = { x: e.clientX, y: e.clientY, dx: 0 };
    if (card.setPointerCapture) {
      try { card.setPointerCapture(e.pointerId); } catch (err) { /* no-op */ }
    }
  });
  card.addEventListener("pointermove", e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy)) {
      drag.dx = dx;
      card.classList.add("fc-dragging");
      card.style.transform =
        `translateX(${dx}px) rotate(${Math.max(-7, Math.min(7, dx / 26))}deg)`;
    }
  });
  const endDrag = () => {
    if (!drag) return;
    const dx = drag.dx;
    drag = null;
    card.classList.remove("fc-dragging");
    card.style.transform = "";
    if (Math.abs(dx) > 64) {
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 350);
      go(dx < 0 ? 1 : -1);
    }
  };
  card.addEventListener("pointerup", endDrag);
  card.addEventListener("pointercancel", endDrag);
  card.onclick = () => { if (!suppressClick) flip(); };
  card.onkeydown = e => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); }
  };
  document.getElementById("fcPrev").onclick = () => go(-1);
  document.getElementById("fcNext").onclick = () => go(1);
  document.getElementById("fcShuffle").onclick = () => {
    for (let i = FC.cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [FC.cards[i], FC.cards[j]] = [FC.cards[j], FC.cards[i]];
    }
    FC.idx = 0; FC.prevPct = 0; renderFlashcard("next"); toast("Deck shuffled.");
  };
  const mark = async known => {
    const knowBtn = document.getElementById("fcKnow");
    const learnBtn = document.getElementById("fcLearn");
    if (USER) {
      knowBtn.disabled = true; learnBtn.disabled = true;
      try {
        await api("/api/flashcards/review", { method: "POST",
          body: JSON.stringify({ card_id: c.id, known }) });
      } catch (e) {
        knowBtn.disabled = false; learnBtn.disabled = false;
        toast(e.message); return;
      }
    }
    /* Guests mark in-session only; the note under the buttons says a
       free account is what saves this tracking. */
    c.known = known;
    go(1);
  };
  document.getElementById("fcKnow").onclick = () => mark(true);
  document.getElementById("fcLearn").onclick = () => mark(false);
}
/* Keyboard: space flips, ← / → move — only on the flashcards route and
   never while typing or when a real button/link has focus (space keeps
   activating that control, as it should). */
document.addEventListener("keydown", e => {
  if (!(location.hash || "").startsWith("#/flashcards")) return;
  const card = document.getElementById("fcCard");
  if (!card) return;
  const t = e.target;
  if (t && t.closest &&
      t.closest("input,textarea,select,[contenteditable]")) return;
  if (e.key === "ArrowRight") {
    e.preventDefault();
    const b = document.getElementById("fcNext"); if (b) b.click();
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    const b = document.getElementById("fcPrev"); if (b) b.click();
  } else if (e.key === " ") {
    if (t && t.closest && t.closest("button,a,#fcCard")) return;
    e.preventDefault();
    card.click();
  }
});

/* ---------------- Mistake Analysis / Bookmarks ---------------- */
function improvementChip(imp) {
  if (!imp) return `<span class="muted small">improvement tracking starts after a few more attempts</span>`;
  const up = imp.change_pp >= 0;
  return `<span class="imp-chip ${up ? "up" : "down"}">${imp.before_accuracy}% → ${imp.now_accuracy}% · ${up ? "+" : ""}${imp.change_pp}%</span>`;
}
function weeklyBars(imp) {
  if (!imp || !imp.weekly) return "";
  const max = Math.max(1, ...imp.weekly.map(w => w.attempts));
  return `<div class="weekly" title="Weekly accuracy, last 8 weeks">${imp.weekly.map(w => `
    <div class="wk"><span class="wk-acc">${w.accuracy == null ? "" : Math.round(w.accuracy) + "%"}</span>
    <div class="wk-bar ${w.accuracy != null && w.accuracy < 50 ? "low" : ""}"
      style="height:${w.attempts ? Math.max(6, Math.round(44 * w.attempts / max)) : 3}px"
      title="Week of ${w.week_start}: ${w.correct}/${w.attempts} correct"></div>
    <span class="wk-label">${w.week_start.slice(5)}</span></div>`).join("")}</div>`;
}
function weakTopicRow(t, rank) {
  return `<div class="weak-row">
    <div class="weak-rank">${rank}</div>
    <div class="weak-main">
      <b>${esc(t.topic)}</b>
      <span class="muted small">${esc(t.exam)} · ${esc(t.subject)}</span>
      <div class="bar-track"><div class="bar-fill ${t.accuracy < 50 ? "low" : ""}" style="width:${t.accuracy}%"></div></div>
      <span class="muted small">${t.correct} correct · ${t.wrong} wrong · ${t.attempted} attempted</span>
      ${improvementChip(t.improvement)}
    </div>
    <div class="weak-acc"><b>${t.accuracy}%</b><span class="muted small">accuracy</span></div>
    <div class="weak-actions">
      <a class="btn small" href="#/mistakes/topic/${t.topic_id}">Notes &amp; flashcards</a>
      <a class="btn secondary small" href="#/mistakes/topic/${t.topic_id}?practice=1">Practice this topic</a>
    </div>
  </div>`;
}
async function viewMistakes() {
  if (!USER) { needLogin("Mistake Analysis"); return; }
  $app.innerHTML = `<h1>Mistake Analysis</h1><div class="skel"></div>`;
  const [an, r] = await Promise.all([api("/api/mistakes/analysis"), api("/api/mistakes")]);
  const t = an.totals;
  let html = `<p class="eyebrow">Where the mistakes are — fix exactly that</p>
    <h1>Mistake Analysis</h1>
    <p class="muted">Every attempt is tracked exam → chapter → topic. A topic is
    called weak only after ${an.min_attempts_for_weak}+ attempts with accuracy
    below ${an.weak_accuracy_below}% — we do not call a topic weak for one or two mistakes.</p>
    <div class="grid cols4">
      <div class="card"><div class="stat-ico">${ICONS.book}</div>
        <div class="stat-num">${t.attempted}</div><div class="stat-label">total attempts</div></div>
      <div class="card"><div class="stat-ico">${ICONS.target}</div>
        <div class="stat-num">${t.accuracy == null ? "—" : t.accuracy + "%"}</div>
        <div class="stat-label">overall accuracy</div></div>
      <div class="card"><div class="stat-ico amber">${ICONS.alert}</div>
        <div class="stat-num">${t.weak_topics}</div><div class="stat-label">weak topics to fix</div></div>
      <div class="card"><div class="stat-ico amber">${ICONS.refresh}</div>
        <div class="stat-num">${r.total}</div><div class="stat-label">open mistakes</div></div>
    </div>`;
  if (!t.attempted) {
    html += emptyState("alert", "No attempts yet",
      "Attempt some PYQs and this page will show exactly which chapter and topic is costing you marks — with notes, flashcards and improvement tracking for each weak topic.",
      "#/library", "Open the library");
    $app.innerHTML = html;
    return;
  }
  html += `<h2>Weakest topics — fix these first</h2>`;
  if (an.weak_topics.length) {
    html += `<div class="card weak-list">` +
      an.weak_topics.map((w, i) => weakTopicRow(w, i + 1)).join("") + `</div>`;
  } else {
    html += `<div class="card"><p style="margin:0">No weak topic right now — every topic
      with ${an.min_attempts_for_weak}+ attempts is at ${an.weak_accuracy_below}% or above.
      Keep practising new chapters to find the next gap.</p></div>`;
  }
  const tracked = an.weak_topics.filter(w => w.improvement);
  if (tracked.length) {
    html += `<h2>Improvement tracking — how much has changed</h2>
      <div class="card">` + tracked.map(w => `
      <div class="imp-row"><div><b>${esc(w.topic)}</b>
        <span class="muted small">${esc(w.exam)} · ${esc(w.subject)}</span><br>
        ${improvementChip(w.improvement)}
        <span class="muted small">${w.improvement.method === "last_7_days_vs_before"
          ? "last 7 days vs before" : "recent attempts vs earlier attempts"}</span></div>
        ${weeklyBars(w.improvement)}</div>`).join("") + `</div>`;
  }
  html += `<h2>Exam → chapter → topic breakdown</h2>`;
  html += an.exams.map(ex => `
    <details class="card breakdown" ${an.exams.length === 1 ? "open" : ""}>
      <summary><b>${esc(ex.exam)}</b> <span class="muted small">${ex.correct}/${ex.attempted} correct · ${ex.accuracy}% accuracy</span></summary>
      ${ex.chapters.map(ch => `
        <div class="bd-chapter"><div class="bar-row">
          <span><b>${esc(ch.chapter)}</b></span>
          <span class="muted small">${ch.correct} correct · ${ch.wrong} wrong · <b>${ch.accuracy}%</b></span>
          <div class="bar-track"><div class="bar-fill ${ch.accuracy < 50 ? "low" : ""}" style="width:${ch.accuracy}%"></div></div></div>
          ${ch.topics.map(tp => `<div class="bd-topic">
            <span>${tp.is_weak ? '<span class="tag weak-tag">weak</span> ' : ""}<a href="#/mistakes/topic/${tp.topic_id}">${esc(tp.topic)}</a></span>
            <span class="muted small">${tp.correct}/${tp.attempted} · <b>${tp.accuracy}%</b></span>
            ${improvementChip(tp.improvement)}</div>`).join("")}
        </div>`).join("")}
    </details>`).join("");
  html += `<h2>Mistakes notebook</h2>
    <p class="muted">${r.total} question(s) whose latest attempt was wrong.
    Answer one correctly here and it graduates out of this notebook.</p>`;
  if (r.capped) html += `<div class="notice">Showing the latest ${r.shown} of ${r.total} mistakes.</div>`;
  $app.innerHTML = html;
  if (!r.questions.length) {
    $app.innerHTML += emptyState("check", "Notebook is empty — nice.",
      "No open mistakes. Attempt more PYQs to keep the analysis honest.",
      "#/library", "Open the library");
    return;
  }
  r.questions.forEach(q => $app.appendChild(practiceCard(q, { showBookmark: true })));
}
async function viewMistakeTopic(topicId, practiceFirst) {
  if (!USER) { needLogin("Weak topic repair"); return; }
  $app.innerHTML = `<h1>Weak topic</h1><div class="skel"></div>`;
  const r = await api(`/api/mistakes/topic/${topicId}`);
  const s = r.stats;
  let html = `<p class="shrink"><a class="btn secondary small" href="#/mistakes">← Mistake Analysis</a></p>
    <p class="eyebrow">${esc(r.topic.exam)} · ${esc(r.topic.subject)}</p>
    <h1>${esc(r.topic.topic)}</h1>
    <div class="grid cols4">
      <div class="card"><div class="stat-num">${s.accuracy == null ? "—" : s.accuracy + "%"}</div>
        <div class="stat-label">your accuracy here</div></div>
      <div class="card"><div class="stat-num">${s.correct}</div><div class="stat-label">correct</div></div>
      <div class="card"><div class="stat-num">${s.wrong}</div><div class="stat-label">wrong</div></div>
      <div class="card"><div class="stat-num">${s.attempted}</div><div class="stat-label">attempted</div></div>
    </div>`;
  if (s.improvement) {
    html += `<div class="card imp-card"><h3>Improvement tracking</h3>
      ${improvementChip(s.improvement)}
      <span class="muted small">${s.improvement.method === "last_7_days_vs_before"
        ? "last 7 days vs before" : "recent attempts vs earlier attempts"}</span>
      ${weeklyBars(s.improvement)}</div>`;
  }
  const practiceHtml = `<h2 id="practiceHead">Practice this topic</h2>
    <p class="muted">Only ${esc(r.topic.topic)} questions. The solution appears only after you attempt.</p>
    <div id="topicPractice"></div>`;
  const notesHtml = `<h2>Short notes</h2>` + (r.notes.length
    ? `<div class="notes-grid">` + r.notes.map(n => `
      <article class="card note-card">
        <span class="tag exam">${esc(n.exam)}</span> <span class="tag">${esc(n.subject)}</span>
        <span class="tag">${n.match_level === "topic" ? "this topic" : "chapter level"}</span>
        <h3>${esc(n.title)}</h3>
        <ul>${(n.points || []).map(pt => `<li>${esc(pt)}</li>`).join("")}</ul>
        ${(n.formulas || []).length ? `<h4>Formulas</h4><ul class="formula-list">${n.formulas.map(f => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}
        ${(n.traps || []).length ? `<h4>Common traps</h4><ul class="trap-list">${n.traps.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      </article>`).join("") + `</div>`
    : `<div class="card"><p style="margin:0">No ready-made short notes for this topic yet —
       use the revision card below, built from your own attempted questions.</p></div>`);
  const cardsHtml = `<h2>Flashcards</h2>
    ${r.flashcards_generated ? `<p class="muted small">No ready-made deck for this topic, so these
      cards are built from solutions of questions you already attempted here.</p>` : ""}
    <div class="mini-cards">` + r.flashcards.map(c => `
      <div class="mini-card" tabindex="0" role="button" aria-label="Flashcard, activate to flip">
        <div class="mini-inner">
          <div class="mini-face"><span class="tag">${esc(c.title || r.topic.topic)}</span>
            <p>${esc(c.front)}</p><span class="muted small">Tap to flip</span></div>
          <div class="mini-face mini-back"><p>${esc(c.back)}</p>
            <span class="muted small">Tap to flip back</span></div>
        </div>
      </div>`).join("") + `</div>`;
  const revisionHtml = r.revision_card.points.length ? `<h2>Revision card — from your attempts</h2>
    <div class="card"><p class="muted small">${esc(r.revision_card.source)}</p>
    ${r.revision_card.points.map(p => `<div class="rev-point">
      <p><b>${p.you_got_it_right ? "✓" : "✗"}</b> ${esc(p.question)}</p>
      <p class="small"><b class="ans">Answer: ${esc(p.answer)}</b></p>
      <p class="small muted">${esc(p.solution || "")}</p></div>`).join("")}</div>` : "";
  html += practiceFirst
    ? practiceHtml + notesHtml + cardsHtml + revisionHtml
    : notesHtml + cardsHtml + revisionHtml + practiceHtml;
  $app.innerHTML = html;
  document.querySelectorAll(".mini-card").forEach(card => {
    const flip = () => card.classList.toggle("flipped");
    card.onclick = flip;
    card.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); } };
  });
  const slot = document.getElementById("topicPractice");
  if (!r.practice_questions.length) {
    slot.innerHTML = emptyState("book", "No questions in this topic",
      "The bank has no questions for this topic yet.", "#/mistakes", "Back to analysis");
  } else {
    r.practice_questions.forEach(q => slot.appendChild(practiceCard(q, { showBookmark: true })));
  }
  if (practiceFirst) {
    const head = document.getElementById("practiceHead");
    if (head) head.scrollIntoView();
  }
}

/* ---------------- Leaderboard (real users, opt-in) ---------------- */
let LB_PERIOD = "overall";
async function viewLeaderboard() {
  $app.innerHTML = `<h1>Leaderboard</h1><div class="skel"></div>`;
  const r = await api("/api/leaderboard?period=" + LB_PERIOD);
  let html = `<p class="eyebrow">Real users, real points — no fake names</p>
    <h1>Leaderboard</h1>
    <p class="muted">${esc(r.points_rule)} Only users who joined themselves are shown, with their chosen display name.</p>
    <div class="tabs">
      <a href="#/leaderboard" class="${LB_PERIOD === "overall" ? "active" : ""}" data-lb="overall">Overall practice</a>
      <a href="#/leaderboard" class="${LB_PERIOD === "daily" ? "active" : ""}" data-lb="daily">Today's daily challenge</a>
    </div>`;
  if (r.me) {
    html += `<div class="notice">You are <b>#${r.me.rank}</b> as
      <b data-no-i18n>${esc(r.me.display_name)}</b> with <b>${r.me.points} points</b>
      (${r.me.correct}/${r.me.attempted} correct, ${r.me.accuracy}%).</div>`;
  }
  if (!r.entries.length) {
    html += emptyState("trophy", "Be the first on the leaderboard",
      LB_PERIOD === "daily"
        ? "Nobody has scored in today's daily challenge yet. Join below, take today's challenge, and your real points will appear here."
        : "No one has joined yet. Join below with a display name and your real practice points will rank you here.",
      USER ? null : "#/register", "Create free account");
  } else {
    html += `<div class="card lb-card"><table class="lb-table">
      <tr><th>Rank</th><th>Student</th><th>Points</th><th>Correct</th><th>Accuracy</th></tr>
      ${r.entries.map(e => `<tr class="${r.me && e.rank === r.me.rank && e.display_name === r.me.display_name ? "me" : ""}">
        <td><b>${e.rank <= 3 ? ["🥇", "🥈", "🥉"][e.rank - 1] : "#" + e.rank}</b></td>
        <td data-no-i18n>${esc(e.display_name)}</td><td><b>${e.points}</b></td>
        <td>${e.correct}/${e.attempted}</td><td>${e.accuracy}%</td></tr>`).join("")}
      </table>
      <p class="muted small" style="margin:.6rem 0 0">${r.total_ranked} student(s) ranked ·
      ${r.total_joined} joined the leaderboard.</p></div>`;
  }
  if (USER) {
    html += `<div class="card" style="margin-top:1rem;max-width:560px">
      <h3>${r.you_joined ? "Your leaderboard name" : "Join the leaderboard"}</h3>
      <p class="muted small">Your privacy is in your hands: only this display name is shown, never your email. You can leave at any time.</p>
      <label class="flabel">Display name</label>
      <input type="text" id="lbName" maxlength="30" placeholder="e.g. AspirantAkarsh"
        value="${esc(r.your_display_name || "")}">
      <div class="qactions">
        <button class="btn" id="lbJoin">${r.you_joined ? "Update name" : "Join leaderboard"}</button>
        ${r.you_joined ? `<button class="btn ghost" id="lbLeave">Leave leaderboard</button>` : ""}
      </div><div id="lbMsg"></div></div>`;
  } else {
    html += `<div class="notice" style="margin-top:1rem">
      <a href="#/register">Create a free account</a> to join the leaderboard with your own display name.</div>`;
  }
  $app.innerHTML = html;
  document.querySelectorAll("[data-lb]").forEach(a => a.onclick = e => {
    e.preventDefault(); LB_PERIOD = a.dataset.lb; viewLeaderboard();
  });
  const joinBtn = document.getElementById("lbJoin");
  if (joinBtn) joinBtn.onclick = async () => {
    try {
      const res = await api("/api/leaderboard/join", { method: "POST",
        body: JSON.stringify({ display_name: document.getElementById("lbName").value }) });
      USER.display_name = res.display_name; USER.leaderboard_opt_in = true;
      toast("Leaderboard joined as " + res.display_name);
      viewLeaderboard();
    } catch (e) {
      document.getElementById("lbMsg").innerHTML =
        `<div class="feedback no">${esc(e.message)}</div>`;
    }
  };
  const leaveBtn = document.getElementById("lbLeave");
  if (leaveBtn) leaveBtn.onclick = async () => {
    try {
      await api("/api/leaderboard/join", { method: "POST",
        body: JSON.stringify({ opt_in: false }) });
      USER.leaderboard_opt_in = false;
      toast("Left the leaderboard. Your practice data stays private.");
      viewLeaderboard();
    } catch (e) { toast(e.message); }
  };
}
async function viewBookmarks() {
  if (!USER) { needLogin("Bookmarks"); return; }
  $app.innerHTML = `<h1>Bookmarks</h1><div class="skel"></div>`;
  const r = await api("/api/bookmarks");
  $app.innerHTML = `<p class="eyebrow">Saved for later</p><h1>Bookmarks</h1>
    <p class="muted">${r.questions.length} saved question(s).</p>`;
  if (!r.questions.length) {
    $app.innerHTML += emptyState("star", "Nothing bookmarked yet",
      "Tap the ☆ on any question in the library or revision and it will wait for you here.",
      "#/library", "Browse questions");
    return;
  }
  r.questions.forEach(q => $app.appendChild(practiceCard(q, {
    showBookmark: true, onBookmark: () => viewBookmarks() })));
}

/* ---------------- Stats ---------------- */
async function viewStats() {
  if (!USER) { needLogin("Your stats"); return; }
  $app.innerHTML = `<h1>Your Stats</h1><div class="skel"></div>`;
  const [s, an] = await Promise.all([api("/api/stats"),
    api("/api/analysis").catch(() => null)]);
  const maxDay = Math.max(1, ...s.activity_7d.map(d => d.attempts));
  const dayName = iso => new Date(iso + "T00:00:00").toLocaleDateString(currentLang === "hi" ? "hi-IN" : "en-IN", { weekday: "narrow" });
  let html = `<p class="eyebrow">From your real attempts — nothing estimated</p><h1>Your Stats</h1>
    <div class="grid cols4">
      <div class="card"><div class="stat-ico">${ICONS.book}</div>
        <div class="stat-num">${s.attempts}</div><div class="stat-label">total attempts</div></div>
      <div class="card"><div class="stat-ico">${ICONS.target}</div>
        <div class="stat-num">${s.accuracy == null ? "—" : s.accuracy + "%"}</div>
        <div class="stat-label">overall accuracy</div></div>
      <div class="card"><div class="stat-ico amber">${ICONS.flame}</div>
        <div class="stat-num">${s.streak}</div><div class="stat-label">day streak · ${s.due_count} due now</div></div>
      <div class="card"><div class="stat-ico amber">${ICONS.alert}</div>
        <div class="stat-num">${s.mistakes}</div><div class="stat-label">open mistakes · ${s.bookmarks} bookmarked</div></div>
    </div>
    <h2>Last 7 days</h2>
    <div class="card"><div class="activity">
      ${s.activity_7d.map(d => `<div class="day">
        <span class="dnum">${d.attempts || ""}</span>
        <div class="col ${d.attempts ? "" : "zero"}" style="height:${Math.max(4, Math.round(78 * d.attempts / maxDay))}px" title="${d.date}: ${d.attempts} attempts, ${d.correct} correct"></div>
        <span class="dlabel">${dayName(d.date)}</span></div>`).join("")}
    </div><p class="small muted" style="margin:.6rem 0 0">Attempts per day. Consistency beats weekend marathons — revision only works if you show up.</p></div>
    <h2>Accuracy by subject</h2>`;
  if (!s.per_subject.length) {
    html += emptyState("chart", "No attempts yet",
      "Your per-subject breakdown appears here after your first revision set or mock — it shows exactly which subject is costing you marks.",
      "#/revision", "Start today's revision");
  } else {
    html += `<div class="card">` + s.per_subject.map(p => `
      <div class="bar-row"><span><b>${esc(p.subject)}</b> <span class="muted small">${esc(p.exam)}</span></span>
      <span class="muted small">${p.correct}/${p.attempts} · <b>${p.accuracy}%</b></span>
      <div class="bar-track"><div class="bar-fill ${p.accuracy < 50 ? "low" : ""}" style="width:${p.accuracy}%"></div></div></div>`).join("") + `</div>`;
  }
  if (an && an.weak_chapters.length) {
    html += `<h2>Weak chapters — fix these first</h2><div class="card">` +
      an.weak_chapters.map(w => `<div class="bar-row">
        <span><b>${esc(w.chapter)}</b> <span class="muted small">${esc(w.subject)} · ${esc(w.exam)}</span></span>
        <span class="muted small">${w.correct}/${w.attempts} · <b>${w.accuracy}%</b>
        · <a href="#/chapter/${w.topic_id}">practise →</a></span>
        <div class="bar-track"><div class="bar-fill ${w.accuracy < 50 ? "low" : ""}" style="width:${w.accuracy}%"></div></div></div>`).join("") + `</div>`;
  }
  if (an && an.analysis_level === "basic") {
    html += `<div class="notice" style="margin-top:1rem">Weak-chapter ranking and
      average time per question appear here once you have attempted a few tests.</div>`;
  }
  if (an && an.recent_tests.length) {
    html += `<h2>Recent tests</h2><div class="card">` +
      an.recent_tests.map(t => `<div class="bar-row">
        <span><b>${esc(t.title || (t.kind === "custom" ? "Custom test" : "Mock test"))}</b>
        <span class="muted small">${esc(String(t.created_at).slice(0, 10))}${t.seconds_taken ? ` · ${fmtTime(t.seconds_taken)}` : ""}</span></span>
        <span><b>${t.score}/${t.total}</b> <span class="muted small">(${t.total ? Math.round(100 * t.score / t.total) : 0}%)</span></span>
        <div class="bar-track"><div class="bar-fill ${t.total && t.score / t.total < 0.5 ? "low" : ""}" style="width:${t.total ? Math.round(100 * t.score / t.total) : 0}%"></div></div></div>`).join("") +
      (an.avg_seconds_per_question != null
        ? `<p class="small muted" style="margin:.7rem 0 0">Average time per question across tests: <b>${an.avg_seconds_per_question}s</b></p>` : "") +
      `</div>`;
  }
  html += `<h2>Today's usage</h2><div class="card">
    Fresh revision sets used today: <b>${s.usage.fresh_sets}</b>
    · Mocks used today: <b>${s.usage.mocks}</b> · Topics studied so far: <b>${s.topics_studied}</b></div>`;
  $app.innerHTML = html;
}

/* ---------------- Profile ---------------- */
async function viewProfile() {
  if (!USER) { needLogin("Your profile"); return; }
  $app.innerHTML = `<h1>Your Profile</h1><div class="skel"></div>`;
  const s = await api("/api/stats").catch(() => null);
  const initial = (USER.name || USER.email).trim().charAt(0).toUpperCase();
  $app.innerHTML = `<p class="eyebrow">Your account</p><h1>Your Profile</h1>
    <div class="card" style="display:flex;gap:1rem;align-items:center;flex-wrap:wrap">
      <span class="avatar" style="width:56px;height:56px;font-size:1.5rem">${esc(initial)}</span>
      <div style="flex:1;min-width:200px">
        <h3 style="margin:0" data-no-i18n>${esc(USER.name || "Aspirant")}</h3>
        <p class="muted" style="margin:.2rem 0" data-no-i18n>${esc(USER.email)}</p>
        <span class="tag exam">${USER.email_verified ? "Email verified ✓" : "Email not verified"}</span>
        <span class="tag">${earlyAccess() || USER.plan !== "free" ? "Full access — free" : "Free plan"}</span>
        ${USER.leaderboard_opt_in && USER.display_name
          ? `<span class="tag">Leaderboard: <span data-no-i18n>${esc(USER.display_name)}</span></span>` : ""}
      </div>
      <a class="btn secondary" href="#/stats">See my stats</a>
    </div>
    ${s ? `<div class="grid cols4" style="margin-top:1rem">
      <div class="card"><div class="stat-num">${s.streak}</div><div class="stat-label">day streak</div></div>
      <div class="card"><div class="stat-num">${s.attempts}</div><div class="stat-label">total attempts</div></div>
      <div class="card"><div class="stat-num">${s.accuracy == null ? "—" : s.accuracy + "%"}</div><div class="stat-label">overall accuracy</div></div>
      <div class="card"><div class="stat-num">${USER.daily_goal || 20}</div><div class="stat-label">daily goal (questions)</div></div>
    </div>` : ""}
    <div class="card" style="margin-top:1rem;max-width:520px">
      <h3 style="margin-top:0">Change password</h3>
      <label class="flabel" for="pfCur">Current password</label>
      <input type="password" id="pfCur" autocomplete="current-password" placeholder="••••••••">
      <label class="flabel" for="pfNew">New password</label>
      <input type="password" id="pfNew" autocomplete="new-password" placeholder="8+ characters">
      <label class="flabel" for="pfNew2">Confirm new password</label>
      <input type="password" id="pfNew2" autocomplete="new-password" placeholder="••••••••">
      <div id="pfMsg" style="margin:.6rem 0"></div>
      <button class="btn" id="pfBtn">Change password</button>
      <p class="small muted" style="margin:.7rem 0 0">Forgot your current password?
      <a href="#/forgot">Reset it by email</a> instead.</p>
    </div>`;
  document.getElementById("pfBtn").onclick = async () => {
    const msg = document.getElementById("pfMsg");
    const cur = document.getElementById("pfCur").value;
    const nw = document.getElementById("pfNew").value;
    const nw2 = document.getElementById("pfNew2").value;
    if (!cur || !nw) {
      msg.innerHTML = `<div class="feedback no">Enter your current and new password.</div>`; return;
    }
    if (nw !== nw2) {
      msg.innerHTML = `<div class="feedback no">New passwords do not match.</div>`; return;
    }
    try {
      const r = await api("/api/change-password", { method: "POST",
        body: JSON.stringify({ current_password: cur, new_password: nw }) });
      if (r.token) { TOKEN = r.token; localStorage.setItem("pyqverse_token", TOKEN); }
      if (r.user) USER = r.user;
      msg.innerHTML = `<div class="feedback ok">Password changed. Use the new password next time you log in.</div>`;
      ["pfCur", "pfNew", "pfNew2"].forEach(id => document.getElementById(id).value = "");
      toast("Password changed ✓");
    } catch (e) {
      msg.innerHTML = `<div class="feedback no">${esc(e.message)}</div>`;
    }
  };
}

/* ---------------- Auth ----------------
   Signup: name + email -> email OTP verification -> password + confirm
   password (live match check) + math captcha -> account is created,
   a welcome email is sent, then the LOGIN page opens.
   Login: email + password, direct (no OTP every time). Only an old
   unverified account needs one-time OTP verification.
   The Google button is hidden unless the server flag
   GOOGLE_LOGIN_ENABLED is on. */
let AUTH_NOTICE = "";
let AUTH_PREFILL_EMAIL = "";
function authTabs(active) {
  return `<div class="auth-tabs" role="tablist">
    <a href="#/register" role="tab" class="${active === "register" ? "on" : ""}">Sign up</a>
    <a href="#/login" role="tab" class="${active === "login" ? "on" : ""}">Sign in / Login</a>
  </div>`;
}
function finishLogin(r, msg) {
  TOKEN = r.token; USER = r.user;
  localStorage.setItem("pyqverse_token", TOKEN);
  renderChrome();
  toast(msg);
  location.hash = "#/";
  route_();
}

function viewAuth(mode) {
  if (mode === "register") { viewRegister(); return; }
  if (USER) { location.hash = "#/"; return; }
  const notice = AUTH_NOTICE; AUTH_NOTICE = "";
  const prefill = AUTH_PREFILL_EMAIL; AUTH_PREFILL_EMAIL = "";
  $app.innerHTML = `<div class="auth-wrap"><div class="card">
    ${authTabs("login")}
    ${notice ? `<div class="auth-notice">${esc(notice)}</div>` : ""}
    <div class="stat-ico" style="width:46px;height:46px;border-radius:13px">${ICONS.book}</div>
    <h1 style="font-size:1.7rem">Welcome back</h1>
    <p class="muted">Enter your email and password to log in directly.</p>
    <div id="googleSlot"></div>
    <label class="flabel" for="auEmail">Email</label>
    <input type="email" id="auEmail" autocomplete="email" placeholder="you@example.com" value="${esc(prefill)}">
    <label class="flabel" for="auPass">Password</label>
    <div class="pass-row"><input type="password" id="auPass" autocomplete="current-password" placeholder="••••••••">
    <button type="button" class="btn ghost small" id="auShow" aria-label="Show password">Show</button></div>
    <div id="auErr" class="err" style="margin:.6rem 0"></div>
    <button class="btn big" id="auBtn" style="width:100%;justify-content:center">Log in</button>
    <p class="small" style="text-align:right;margin:.5rem 0 0"><a href="#/forgot">Forgot password?</a></p>
    <p class="small muted" style="text-align:center;margin-top:1rem">New here? <a href="#/register">Create an account</a></p>
  </div></div>`;
  const showBtn = document.getElementById("auShow");
  showBtn.onclick = () => {
    const inp = document.getElementById("auPass");
    inp.type = inp.type === "password" ? "text" : "password";
    showBtn.textContent = inp.type === "password" ? "Show" : "Hide";
  };
  const submit = async () => {
    const email = document.getElementById("auEmail").value.trim();
    const password = document.getElementById("auPass").value;
    const err = document.getElementById("auErr");
    const btn = document.getElementById("auBtn");
    if (!email || !password) { err.textContent = "Enter your email and password."; return; }
    btn.disabled = true; btn.textContent = "Logging in…";
    try {
      const r = await api("/api/login", { method: "POST",
        body: JSON.stringify({ email, password, lang: currentLang }) });
      if (r.otp_required) {
        // Old account, email verification pending - one-time OTP.
        viewOtp({ email, password, firstResp: r });
      } else {
        finishLogin(r, "Welcome back" + (r.user.name ? ", " + r.user.name.split(" ")[0] : "") + "!");
      }
    } catch (e) {
      err.textContent = e.message;
      btn.disabled = false; btn.textContent = "Log in";
    }
  };
  document.getElementById("auBtn").onclick = submit;
  document.getElementById("auPass").addEventListener("keydown",
    e => { if (e.key === "Enter") submit(); });
  initGoogleButton();
}

/* Signup on ONE screen, top to bottom: Name -> Email (+ Verify
   button, active on a valid email) -> OTP opens right there ->
   check mark when verified -> Password + Confirm (live match
   check) -> captcha -> "Create account" active only when all
   is ready. */
function viewRegister() {
  if (USER) { location.hash = "#/"; return; }
  $app.innerHTML = `<div class="auth-wrap"><div class="card">
    ${authTabs("register")}
    <div class="stat-ico" style="width:46px;height:46px;border-radius:13px">${ICONS.book}</div>
    <h1 style="font-size:1.7rem">Create your free account</h1>
    <p class="muted">Enter your name and email, verify your email, set a password — that is it, your account is ready. Everything happens on this screen.</p>
    <div id="googleSlot"></div>
    <label class="flabel" for="suName">Your name</label>
    <input type="text" id="suName" autocomplete="name" placeholder="e.g. Akarsh Pandey">
    <label class="flabel" for="suEmail">Email</label>
    <div class="email-row">
      <input type="email" id="suEmail" autocomplete="email" placeholder="you@example.com">
      <button type="button" class="btn secondary" id="suVerifyBtn" disabled>Verify</button>
    </div>
    <div id="suExists" class="notice" hidden style="margin:.6rem 0 0">
      <b>Account already exists</b>
      <div style="display:flex;gap:.6rem;flex-wrap:wrap;margin-top:.55rem">
        <button type="button" class="btn small" id="suExistsLogin">Sign in</button>
        <button type="button" class="btn secondary small" id="suExistsForgot">Forgot password / Reset password</button>
      </div>
    </div>
    <div id="suVerified" class="verified-badge" hidden>✓ Email verified</div>
    <div id="suOtpBox" hidden>
      <label class="flabel" for="suOtp">6-digit OTP sent to your email</label>
      <div class="email-row">
        <input type="text" id="suOtp" class="otp-input" inputmode="numeric"
          autocomplete="one-time-code" maxlength="6" placeholder="••••••">
        <button type="button" class="btn secondary" id="suOtpBtn" disabled>Verify OTP</button>
      </div>
      <div id="suDevOtp"></div>
      <p class="small muted" style="margin:.45rem 0 0">The OTP has been sent to your email (check your spam folder too). It is valid for 10 minutes.
      <button type="button" class="link-btn" id="suResend" disabled>Resend</button>
      <span id="suTimer"></span></p>
    </div>
    <label class="flabel" for="suPass">Password</label>
    <div class="pass-row"><input type="password" id="suPass" autocomplete="new-password" placeholder="••••••••">
    <button type="button" class="btn ghost small" id="suShow" aria-label="Show password">Show</button></div>
    <label class="flabel" for="suPass2">Confirm password</label>
    <input type="password" id="suPass2" autocomplete="new-password" placeholder="••••••••">
    <div id="suMatch" class="small" style="margin:.35rem 0 0;min-height:1.1em"></div>
    <label class="flabel" for="suCaptchaAns">Solve the captcha</label>
    <div class="captcha-row">
      <span class="captcha-q" id="suCaptchaQ">…</span>
      <input type="text" id="suCaptchaAns" inputmode="numeric" autocomplete="off" placeholder="Answer">
      <button type="button" class="btn ghost small" id="suCaptchaRefresh" aria-label="New captcha">↻ New</button>
    </div>
    <div id="suErr" class="err" style="margin:.6rem 0"></div>
    <button class="btn big" id="suBtn" disabled style="width:100%;justify-content:center">Create account</button>
    <p class="small muted" style="text-align:center;margin-top:1rem">
      Already have an account? <a href="#/login">Sign in / Login</a></p>
  </div></div>`;

  const $ = id => document.getElementById(id);
  const nameEl = $("suName"), emailEl = $("suEmail"),
    verifyBtn = $("suVerifyBtn"), otpBox = $("suOtpBox"),
    otpEl = $("suOtp"), otpBtn = $("suOtpBtn"),
    p1El = $("suPass"), p2El = $("suPass2"), matchEl = $("suMatch"),
    captchaAns = $("suCaptchaAns"), err = $("suErr"), btn = $("suBtn");
  let signupToken = "", verifiedEmail = "", captchaId = "",
    otpSentFor = "", cooldownTimer = null;
  const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const refresh = () => {
    const email = emailEl.value.trim();
    const emailOk = EMAIL_OK.test(email);
    verifyBtn.disabled = !emailOk || !!signupToken;
    verifyBtn.textContent = signupToken ? "✓ Verified" : "Verify";
    otpBtn.disabled = !/^\d{6}$/.test(otpEl.value.trim());
    if (!p2El.value) { matchEl.textContent = ""; }
    else if (p1El.value === p2El.value) {
      matchEl.textContent = "✓ Passwords match";
      matchEl.style.color = "var(--accent-dark)"; matchEl.style.fontWeight = "";
    } else {
      matchEl.textContent = "✗ Passwords do not match";
      matchEl.style.color = "var(--bad)"; matchEl.style.fontWeight = "700";
    }
    btn.disabled = !(nameEl.value.trim() && signupToken &&
      verifiedEmail === email.toLowerCase() &&
      p1El.value.length >= 8 && p1El.value === p2El.value &&
      captchaId && captchaAns.value.trim());
  };

  const loadCaptcha = async () => {
    const q = $("suCaptchaQ");
    if (!q) return;
    q.textContent = "…"; captchaId = ""; refresh();
    try {
      const r = await api("/api/register/captcha");
      captchaId = r.captcha_id;
      q.textContent = r.question;
      captchaAns.value = "";
    } catch (e) {
      q.textContent = "Captcha could not be loaded";
      err.textContent = e.message;
    }
    refresh();
  };
  loadCaptcha();
  $("suCaptchaRefresh").onclick = loadCaptcha;
  $("suShow").onclick = () => {
    p1El.type = p1El.type === "password" ? "text" : "password";
    $("suShow").textContent = p1El.type === "password" ? "Show" : "Hide";
  };

  const startCooldown = () => {
    let left = 30;
    const resend = $("suResend"), timer = $("suTimer");
    clearInterval(cooldownTimer);
    const tick = () => {
      if (!document.getElementById("suResend")) {
        clearInterval(cooldownTimer); return;
      }
      resend.disabled = left > 0;
      timer.textContent = left > 0 ? `(${left}s)` : "";
      if (left <= 0) { clearInterval(cooldownTimer); return; }
      left -= 1;
    };
    tick();
    cooldownTimer = setInterval(tick, 1000);
  };

  const sendOtp = async (resend) => {
    const name = nameEl.value.trim();
    const email = emailEl.value.trim();
    if (!name) { err.textContent = "Enter your name first."; nameEl.focus(); return; }
    err.textContent = "";
    verifyBtn.disabled = true;
    verifyBtn.textContent = "Sending OTP…";
    try {
      const r = resend
        ? await api("/api/register/resend-otp", { method: "POST",
            body: JSON.stringify({ email, lang: currentLang }) })
        : await api("/api/register", { method: "POST",
            body: JSON.stringify({ name, email, lang: currentLang }) });
      otpSentFor = email.toLowerCase();
      otpBox.hidden = false;
      $("suDevOtp").innerHTML = r.dev_otp
        ? `<div class="notice" style="margin:.6rem 0 0"><b>Dev mode:</b>
           email service is not set up, the OTP is <b>${esc(r.dev_otp)}</b></div>`
        : "";
      toast(r.dev_otp ? `Dev mode OTP: ${r.dev_otp}` : "OTP sent to your email.");
      startCooldown();
      otpEl.focus();
    } catch (e) {
      if (e.data && e.data.account_exists) {
        otpBox.hidden = true;
        $("suExists").hidden = false;
        err.textContent = "";
      } else {
        err.textContent = e.message;
      }
    }
    refresh();
  };
  verifyBtn.onclick = () => sendOtp(false);
  $("suExistsLogin").onclick = () => {
    AUTH_PREFILL_EMAIL = emailEl.value.trim().toLowerCase();
    location.hash = "#/login";
  };
  $("suExistsForgot").onclick = () => {
    AUTH_PREFILL_EMAIL = emailEl.value.trim().toLowerCase();
    location.hash = "#/forgot";
  };
  $("suResend").onclick = () => sendOtp(true);

  const verifyOtp = async () => {
    const email = emailEl.value.trim();
    const code = otpEl.value.trim();
    if (!/^\d{6}$/.test(code)) return;
    otpBtn.disabled = true;
    otpBtn.textContent = "Checking…";
    err.textContent = "";
    try {
      const r = await api("/api/register/verify-otp", { method: "POST",
        body: JSON.stringify({ email, otp: code }) });
      signupToken = r.signup_token;
      verifiedEmail = email.toLowerCase();
      otpBox.hidden = true;
      $("suVerified").hidden = false;
      nameEl.disabled = true;
      emailEl.disabled = true;
      toast("Email verified ✓");
      p1El.focus();
    } catch (e) {
      err.textContent = e.message;
      otpEl.select();
    }
    otpBtn.textContent = "Verify OTP";
    refresh();
  };
  otpBtn.onclick = verifyOtp;
  otpEl.addEventListener("keydown", e => { if (e.key === "Enter") verifyOtp(); });

  [nameEl, emailEl, p1El, p2El, captchaAns].forEach(el =>
    el.addEventListener("input", refresh));
  emailEl.addEventListener("input", () => {
    $("suExists").hidden = true;
    // Email changed after the OTP was sent: the old OTP is
    // useless, so reset.
    if (otpSentFor && emailEl.value.trim().toLowerCase() !== otpSentFor
        && !signupToken) {
      otpSentFor = ""; otpBox.hidden = true; otpEl.value = "";
    }
    refresh();
  });
  otpEl.addEventListener("input", () => {
    otpEl.value = otpEl.value.replace(/\D/g, "").slice(0, 6);
    refresh();
    if (/^\d{6}$/.test(otpEl.value)) verifyOtp();
  });

  btn.onclick = async () => {
    err.textContent = "";
    btn.disabled = true; btn.textContent = "Creating your account…";
    try {
      const r = await api("/api/register/set-password", { method: "POST",
        body: JSON.stringify({ signup_token: signupToken,
          password: p1El.value, confirm_password: p2El.value,
          lang: currentLang,
          captcha_id: captchaId,
          captcha_answer: captchaAns.value.trim() }) });
      track("signup_completed");
      AUTH_NOTICE = "Your account is created" +
        (nameEl.value.trim() ? ", " + nameEl.value.trim().split(" ")[0] : "") + "! " +
        (r.welcome_email_sent ? "A notification has been sent to your email. " : "") +
        "Now log in with your email and password.";
      AUTH_PREFILL_EMAIL = verifiedEmail;
      toast("Account created — now log in");
      location.hash = "#/login";
    } catch (e) {
      err.textContent = e.message;
      btn.textContent = "Create account";
      if (/captcha/i.test(e.message)) loadCaptcha();
      refresh();
    }
  };
  refresh();
  initGoogleButton();
}

/* OTP screen only for legacy unverified logins (the signup OTP
   happens on the signup screen itself). Resend has a 30s cooldown. */
function viewOtp({ email, password, firstResp }) {
  $app.innerHTML = `<div class="auth-wrap"><div class="card">
    ${authTabs("login")}
    <div class="stat-ico" style="width:46px;height:46px;border-radius:13px">${ICONS.check}</div>
    <h1 style="font-size:1.7rem">Enter the OTP</h1>
    <p class="muted">We have sent a 6-digit OTP to <b>${esc(email)}</b>.
    Open your email (check your spam folder too) and enter the code here.
    The code is valid for 10 minutes.</p>
    ${firstResp && firstResp.dev_otp ? `<div class="notice" style="margin:0 0 1rem">
      <b>Dev mode:</b> email service is not set up, the OTP is <b>${esc(firstResp.dev_otp)}</b></div>` : ""}
    <label class="flabel" for="otpCode">6-digit OTP</label>
    <input type="text" id="otpCode" class="otp-input" inputmode="numeric"
      autocomplete="one-time-code" maxlength="6" placeholder="••••••">
    <div id="otpErr" class="err" style="margin:.6rem 0"></div>
    <button class="btn big" id="otpBtn" style="width:100%;justify-content:center">Verify</button>
    <p class="small muted" style="text-align:center;margin-top:1rem">
      Did not get the OTP? <button type="button" class="link-btn" id="otpResend" disabled>Resend</button>
      <span id="otpTimer"></span></p>
    <p class="small muted" style="text-align:center">
      <a href="#/login">Change email</a></p>
  </div></div>`;
  const input = document.getElementById("otpCode");
  input.focus();
  input.addEventListener("input", () => {
    input.value = input.value.replace(/\D/g, "").slice(0, 6);
  });
  let cooldown = 30;
  const resendBtn = document.getElementById("otpResend");
  const timerEl = document.getElementById("otpTimer");
  const tick = () => {
    if (!document.getElementById("otpResend")) return;
    if (cooldown > 0) {
      resendBtn.disabled = true;
      timerEl.textContent = `(${cooldown}s)`;
      cooldown -= 1;
      setTimeout(tick, 1000);
    } else {
      resendBtn.disabled = false;
      timerEl.textContent = "";
    }
  };
  tick();
  resendBtn.onclick = async () => {
    resendBtn.disabled = true;
    try {
      const r = await api("/api/login/resend-otp", { method: "POST",
        body: JSON.stringify({ email, password, lang: currentLang }) });
      toast(r.dev_otp ? `Dev mode OTP: ${r.dev_otp}` : "A new OTP has been sent.");
    } catch (e) {
      document.getElementById("otpErr").textContent = e.message;
    }
    cooldown = 30; tick();
  };
  const verify = async () => {
    const code = input.value.trim();
    if (!/^\d{6}$/.test(code)) {
      document.getElementById("otpErr").textContent = "Enter the 6-digit OTP.";
      return;
    }
    const btn = document.getElementById("otpBtn");
    btn.disabled = true;
    btn.textContent = "Checking…";
    try {
      const r = await api("/api/login/verify-otp", { method: "POST",
        body: JSON.stringify({ email, otp: code }) });
      finishLogin(r, "Email verified. Welcome back!");
    } catch (e) {
      document.getElementById("otpErr").textContent = e.message;
      btn.disabled = false;
      btn.textContent = "Verify";
      input.select();
    }
  };
  document.getElementById("otpBtn").onclick = verify;
  input.addEventListener("keydown", e => { if (e.key === "Enter") verify(); });
}

let AUTH_CONFIG = null;
async function initGoogleButton() {
  const slot = document.getElementById("googleSlot");
  if (!slot) return;
  try {
    if (!AUTH_CONFIG) AUTH_CONFIG = await api("/api/auth/config");
  } catch (e) { return; }
  if (!AUTH_CONFIG.google_enabled) { slot.innerHTML = ""; return; }
  slot.innerHTML = `<div id="gBtn" style="display:flex;justify-content:center;margin-bottom:.4rem"></div>
    <div class="or-divider"><span>or with email</span></div>`;
  const render = () => {
    if (!window.google || !window.google.accounts) return;
    window.google.accounts.id.initialize({
      client_id: AUTH_CONFIG.google_client_id,
      callback: async resp => {
        try {
          const r = await api("/api/auth/google", { method: "POST",
            body: JSON.stringify({ credential: resp.credential, lang: currentLang }) });
          TOKEN = r.token; USER = r.user;
          localStorage.setItem("pyqverse_token", TOKEN);
          renderChrome();
          toast("Signed in with Google. Welcome!");
          location.hash = "#/"; route_();
        } catch (e) { toast(e.message); }
      },
    });
    window.google.accounts.id.renderButton(document.getElementById("gBtn"),
      { theme: "outline", size: "large", width: 320,
        text: "continue_with", shape: "pill" });
  };
  if (window.google && window.google.accounts) { render(); return; }
  const s = document.createElement("script");
  s.src = "https://accounts.google.com/gsi/client";
  s.async = true; s.defer = true; s.onload = render;
  document.head.appendChild(s);
}

function viewForgot() {
  const prefill = AUTH_PREFILL_EMAIL; AUTH_PREFILL_EMAIL = "";
  $app.innerHTML = `<div class="auth-wrap"><div class="card">
    <h1 style="font-size:1.7rem">Forgot your password?</h1>
    <p class="muted">Enter your account email and we'll send a reset link (valid 1 hour).</p>
    <label class="flabel" for="fgEmail">Email</label>
    <input type="email" id="fgEmail" autocomplete="email" placeholder="you@example.com" value="${esc(prefill)}">
    <div id="fgMsg" style="margin:.7rem 0"></div>
    <button class="btn big" id="fgBtn" style="width:100%;justify-content:center">Send reset link</button>
    <p class="small muted" style="text-align:center;margin-top:1rem">
      Remembered it? <a href="#/login">Log in</a></p>
  </div></div>`;
  document.getElementById("fgBtn").onclick = async () => {
    const btn = document.getElementById("fgBtn");
    const email = document.getElementById("fgEmail").value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) {
      document.getElementById("fgMsg").innerHTML =
        `<div class="feedback no">Enter a valid email address first.</div>`;
      return;
    }
    btn.disabled = true;
    try {
      const r = await api("/api/forgot-password", { method: "POST",
        body: JSON.stringify({ email, lang: currentLang }) });
      const devHash = r.dev_reset_link ? r.dev_reset_link.split("#")[1] : "";
      document.getElementById("fgMsg").innerHTML =
        `<div class="feedback ok">${esc(r.detail)}${devHash
          ? `<br><a href="#${esc(devHash)}">Open reset link (dev)</a>` : ""}</div>`;
      btn.textContent = "Send again";
    } catch (e) {
      document.getElementById("fgMsg").innerHTML = `<div class="feedback no">${esc(e.message)}</div>`;
    } finally { btn.disabled = false; }
  };
}

function viewReset(token) {
  $app.innerHTML = `<div class="auth-wrap"><div class="card">
    <h1 style="font-size:1.7rem">Set a new password</h1>
    <p class="muted">Choose a password of 8+ characters.</p>
    <label class="flabel" for="rsPass">New password</label>
    <input type="password" id="rsPass" autocomplete="new-password" placeholder="••••••••">
    <div id="rsMsg" style="margin:.7rem 0"></div>
    <button class="btn big" id="rsBtn" style="width:100%;justify-content:center">Reset password</button>
  </div></div>`;
  document.getElementById("rsBtn").onclick = async () => {
    try {
      await api("/api/reset-password", { method: "POST",
        body: JSON.stringify({ token,
          password: document.getElementById("rsPass").value }) });
      toast("Password changed — now log in with your new password.");
      location.hash = "#/login"; route_();
    } catch (e) {
      document.getElementById("rsMsg").innerHTML =
        `<div class="feedback no">${esc(e.message)} <a href="#/forgot">Request a new link</a></div>`;
    }
  };
}


/* ---------------- Diagrams, Notes, Papers, Weightage, Planner ------- */
/* L6 defense-in-depth: diagram SVG comes from trusted seed data, but never
   inject it raw. Parse it and keep only drawing elements/attributes —
   script/foreignObject/event handlers/javascript: URLs are stripped, so a
   compromised or contributed seed cannot become stored XSS. */
const _SVG_TAGS = new Set(["svg", "g", "defs", "path", "circle", "ellipse",
  "line", "polyline", "polygon", "rect", "text", "tspan", "title", "desc",
  "marker", "lineargradient", "radialgradient", "stop", "pattern",
  "clippath", "mask", "symbol", "use"]);
const _svgCache = new Map();
function sanitizeSvg(svg) {
  if (_svgCache.has(svg)) return _svgCache.get(svg);
  let out = "";
  try {
    const doc = new DOMParser().parseFromString(String(svg), "image/svg+xml");
    const root = doc.documentElement;
    if (root && root.localName === "svg" && !doc.querySelector("parsererror")) {
      const walk = (node) => {
        [...node.children].forEach(el => {
          if (!_SVG_TAGS.has(el.localName.toLowerCase())) { el.remove(); return; }
          [...el.attributes].forEach(a => {
            const name = a.name.toLowerCase();
            const val = a.value.replace(/[\u0000-\u0020]/g, "").toLowerCase();
            if (name.startsWith("on") || name === "style" || name === "src" ||
                ((name === "href" || name.endsWith(":href")) && !a.value.trim().startsWith("#")) ||
                val.includes("javascript:") || val.includes("vbscript:") ||
                val.includes("data:text/html")) {
              el.removeAttribute(a.name);
            }
          });
          walk(el);
        });
      };
      [...root.attributes].forEach(a => {
        if (a.name.toLowerCase().startsWith("on")) root.removeAttribute(a.name);
      });
      walk(root);
      out = new XMLSerializer().serializeToString(root);
    }
  } catch (e) { out = ""; }
  if (_svgCache.size > 200) _svgCache.clear();
  _svgCache.set(svg, out);
  return out;
}
function diagramHtml(q) {
  if (!q.diagram || !q.diagram.svg) return "";
  const svg = sanitizeSvg(q.diagram.svg);
  if (!svg) return "";
  return `<figure class="diagram">${svg}
    <figcaption><b>${esc(q.diagram.title)}</b>${q.diagram.caption ? " — " + esc(q.diagram.caption) : ""}</figcaption></figure>`;
}

let NOTES_STATE = { exam: "", subject: "", q: "" };
async function viewNotes() {
  $app.innerHTML = `<h1>Short Notes</h1><div class="skel"></div>`;
  const p = new URLSearchParams();
  if (NOTES_STATE.exam) p.set("exam", NOTES_STATE.exam);
  if (NOTES_STATE.subject) p.set("subject", NOTES_STATE.subject);
  if (NOTES_STATE.q) p.set("q", NOTES_STATE.q);
  const r = await api("/api/notes?" + p.toString());
  $app.innerHTML = `<p class="eyebrow">Revise in minutes</p><h1>Short Notes</h1>
    <p class="muted">${r.count} of ${r.total} topic notes — key points, formulas and common traps.
    Print or save any note for offline revision.</p>
    ${r.capped ? `<div class="notice">Showing ${r.count} of ${r.matching} matching notes. <a href="#/register">Create a free account</a> to unlock every short note.</div>` : ""}
    <div class="toolbar"><div><label class="flabel">Exam</label>
      <select id="ntExam"><option value="">All exams</option>
      ${r.exams.map(e => `<option ${NOTES_STATE.exam === e ? "selected" : ""}>${esc(e)}</option>`).join("")}</select></div>
      <div><label class="flabel">Subject</label>
      <select id="ntSubject"><option value="">All subjects</option>
      ${(r.subjects || []).map(s => `<option ${NOTES_STATE.subject === s ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></div>
      <div><label class="flabel">Search topics</label>
      <input type="search" id="ntQ" placeholder="e.g. thermodynamics, polity…" value="${esc(NOTES_STATE.q)}"></div>
      <div class="shrink"><button class="btn" id="ntGo">Search</button></div></div>
    <div class="notes-grid" id="notesGrid">${(NOTES_STATE.all ? r.notes : r.notes.slice(0, 24)).map(n => `
      <article class="card note-card">
        <span class="tag exam">${esc(n.exam)}</span> <span class="tag">${esc(n.subject)}</span>
        <h3>${esc(n.title)}</h3>
        <ul>${(n.points || []).map(pt => `<li>${esc(pt)}</li>`).join("")}</ul>
        ${(n.formulas || []).length ? `<h4>Formulas</h4><ul class="formula-list">${n.formulas.map(f => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}
        ${(n.traps || []).length ? `<h4>Common traps</h4><ul class="trap-list">${n.traps.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
        <button class="btn ghost small" data-print="${esc(n.id)}">Print / save PDF</button>
      </article>`).join("") || emptyState("book", "No notes match", "Try another exam or search.", null, null)}
    </div>
    ${!NOTES_STATE.all && r.notes.length > 24 ? `<button class="btn secondary" id="ntMore">Show all ${r.notes.length} notes</button>` : ""}`;
  const ntMore = document.getElementById("ntMore");
  if (ntMore) ntMore.onclick = () => { NOTES_STATE.all = true; viewNotes(); };
  const applyNotes = (resetSubject) => {
    NOTES_STATE.exam = document.getElementById("ntExam").value;
    NOTES_STATE.subject = resetSubject ? ""
      : document.getElementById("ntSubject").value;
    NOTES_STATE.q = document.getElementById("ntQ").value.trim();
    NOTES_STATE.all = false;
    viewNotes();
  };
  document.getElementById("ntGo").onclick = () => applyNotes(false);
  /* Exam/subject apply immediately; changing exam clears the subject
     (subject list is scoped to the exam, so the old one may not exist). */
  document.getElementById("ntExam").onchange = () => applyNotes(true);
  document.getElementById("ntSubject").onchange = () => applyNotes(false);
  document.getElementById("ntQ").addEventListener("keydown",
    e => { if (e.key === "Enter") applyNotes(false); });
  document.querySelectorAll("[data-print]").forEach(b => b.onclick = () => {
    const card = b.closest(".note-card");
    const w = window.open("", "_blank");
    w.document.write(`<html><head><title>PYQVerse note</title><style>
      body{font-family:Georgia,serif;max-width:720px;margin:2rem auto;padding:0 1rem;line-height:1.55}
      .tag{font-size:.8rem;color:#555} button{display:none}</style></head>
      <body>${card.innerHTML}</body></html>`);
    w.document.close(); w.focus(); w.print();
  });
}

async function viewPapers() {
  if (!USER) { needLogin("Previous-Year Papers", "Paper mode runs a full year paper under exam timing and saves your analysis."); return; }
  const exams = await loadExams();
  $app.innerHTML = `<p class="eyebrow">Full paper, real timing</p><h1>Previous-Year Papers</h1>
    <p class="muted">Pick an exam and year — every question from that paper in our bank,
    2 minutes per question, solutions only after you submit.
    ${earlyAccess() || USER.plan !== "free" ? "The complete paper, start to finish." : "First 15 questions of the paper."}</p>
    <div class="card"><div class="toolbar">
      <div><label class="flabel">Exam</label><select id="ppExam">${examOptionsHtml()}</select></div>
      <div><label class="flabel">Year</label><select id="ppYear"></select></div>
      <div class="shrink"><button class="btn" id="ppStart">Start paper</button></div>
    </div><div id="ppMsg"></div></div>
    <div id="weightSlot" style="margin-top:1rem"></div>
    <div id="mkSlot" style="margin-top:1rem"></div>`;
  const exSel = document.getElementById("ppExam");
  const yrSel = document.getElementById("ppYear");
  async function fillYears() {
    const r = await api("/api/papers?exam_id=" + exSel.value);
    yrSel.innerHTML = r.papers.map(p =>
      `<option value="${p.year}">${p.year} · ${p.n} questions</option>`).join("");
    renderWeightage(parseInt(exSel.value, 10));
  }
  exSel.onchange = fillYears; await fillYears();
  document.getElementById("ppStart").onclick = async () => {
    try {
      const r = await api("/api/papers/start", { method: "POST",
        body: JSON.stringify({ exam_id: parseInt(exSel.value, 10),
                               year: parseInt(yrSel.value, 10) }) });
      const ex = exams.find(e => e.id == exSel.value);
      if (r.truncated) toast(`First ${r.count} of ${r.full_total} questions.`);
      startTest(r.questions, r.questions.length * (r.seconds_per_question || 120),
                "paper", `${ex ? ex.code : "Paper"} ${r.year} paper`, r.session_id);
    } catch (e) {
      document.getElementById("ppMsg").innerHTML =
        `<div class="notice">${esc(e.message)}</div>`;
    }
  };
}

async function renderWeightage(examId) {
  const slot = document.getElementById("weightSlot");
  if (!slot) return;
  const r = await api("/api/weightage?exam_id=" + examId);
  const top = r.topics.slice(0, 15);
  slot.innerHTML = `<div class="card"><h3>Topic weightage — where questions come from</h3>
    <p class="muted small">Real counts from ${r.total} questions in our bank
    (${r.years.length ? r.years[0] + "–" + r.years[r.years.length - 1] : ""}).
    Bigger share = revise first.</p>
    ${top.map(t => `<div class="weight-row"><span class="weight-name">${esc(t.subject)} · ${esc(t.topic)}</span>
      <span class="weight-bar"><span style="width:${Math.min(100, t.share_pct * 4)}%"></span></span>
      <b>${t.total}</b><span class="muted small">${t.share_pct}%</span></div>`).join("")}
  </div>`;
}

let POMO = { left: 25 * 60, timer: null, running: false };
async function viewPlanner() {
  if (!USER) { needLogin("Study Planner", "Plan your days and focus with the built-in Pomodoro timer."); return; }
  const r = await api("/api/planner");
  const today = new Date().toISOString().slice(0, 10);
  $app.innerHTML = `<p class="eyebrow">Plan · focus · finish</p><h1>Study Planner</h1>
    <div class="planner-grid">
    <div class="card"><h3>Add a task</h3>
      <label class="flabel">What will you study?</label>
      <input type="text" id="plTitle" placeholder="e.g. GATE-EC Networks 20 PYQs">
      <label class="flabel">Date</label>
      <input type="date" id="plDate" value="${today}">
      <button class="btn" id="plAdd" style="margin-top:.6rem">Add task</button>
      <div id="plList" style="margin-top:1rem">
      ${r.tasks.map(t => `<div class="task-row ${t.done ? "done" : ""}">
        <button class="chip" data-toggle="${t.id}">${t.done ? "✓" : "○"}</button>
        <span class="task-title">${esc(t.title)}</span>
        <span class="muted small">${esc(t.date)}</span>
        <button class="iconbtn" data-del="${t.id}" title="Delete">×</button></div>`).join("")
        || `<p class="muted">No tasks yet — add your first study block above.</p>`}
      </div></div>
    <div class="card pomo"><h3>Pomodoro focus timer</h3>
      <div class="pomo-time" id="pomoTime">${fmtTime(POMO.left)}</div>
      <p class="muted small">25 minutes focus, then a 5 minute break. Phone away, one topic only.</p>
      <div class="qactions" style="justify-content:center">
        <button class="btn" id="pomoStart">${POMO.running ? "Pause" : "Start focus"}</button>
        <button class="btn secondary" id="pomoReset">Reset</button>
        <button class="btn ghost" id="pomoBreak">5-min break</button>
      </div></div></div>`;
  document.getElementById("plAdd").onclick = async () => {
    try {
      await api("/api/planner", { method: "POST", body: JSON.stringify({
        title: document.getElementById("plTitle").value,
        date: document.getElementById("plDate").value }) });
      viewPlanner();
    } catch (e) { toast(e.message); }
  };
  document.querySelectorAll("[data-toggle]").forEach(b => b.onclick = async () => {
    await api(`/api/planner/${b.dataset.toggle}/toggle`, { method: "POST" });
    viewPlanner();
  });
  document.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    await api(`/api/planner/${b.dataset.del}`, { method: "DELETE" });
    viewPlanner();
  });
  const timeEl = document.getElementById("pomoTime");
  document.getElementById("pomoStart").onclick = (e) => {
    if (POMO.running) {
      clearInterval(POMO.timer); POMO.running = false; e.target.textContent = "Start focus";
      return;
    }
    POMO.running = true; e.target.textContent = "Pause";
    POMO.timer = setInterval(() => {
      POMO.left = Math.max(0, POMO.left - 1);
      if (timeEl.isConnected) timeEl.textContent = fmtTime(POMO.left);
      if (POMO.left === 0) {
        clearInterval(POMO.timer); POMO.running = false;
        toast("Focus block done — take your break.");
      }
    }, 1000);
  };
  document.getElementById("pomoReset").onclick = () => {
    clearInterval(POMO.timer); POMO = { left: 25 * 60, timer: null, running: false };
    viewPlanner();
  };
  document.getElementById("pomoBreak").onclick = () => {
    clearInterval(POMO.timer); POMO = { left: 5 * 60, timer: null, running: false };
    viewPlanner();
  };
}

/* ---------------- Router ---------------- */
const ROUTES = {
  "/": viewHome, "/revision": viewRevision, "/library": viewLibrary,
  "/mock": viewMock, "/custom": viewCustom, "/chapters": viewChapters,
  "/daily": viewDaily, "/flashcards": viewFlashcards, "/notes": viewNotes,
  "/papers": viewPapers, "/planner": viewPlanner,
  "/notebooks": viewNotebooks, "/bookmarks": viewNotebooks,
  "/mistakes": viewMistakes, "/leaderboard": viewLeaderboard,
  "/stats": viewStats, "/profile": viewProfile,
  "/login": () => viewAuth("login"), "/register": () => viewAuth("register"),
  "/forgot": viewForgot,
};
let LAST_HASH = location.hash;
async function route_() {
  if (MOCK && MOCK.left > 0 && !MOCK.submitting) {
    if (!confirm(trText("A test is in progress. Leave and lose your answers? (The daily test count is already used.)"))) {
      history.replaceState(null, "", LAST_HASH || "#/mock");
      return;
    }
  }
  LAST_HASH = location.hash;
  if (MOCK && MOCK.timer) clearInterval(MOCK.timer);
  MOCK = null;
  renderChrome();
  const raw = location.hash.replace(/^#/, "") || "/";
  const path = raw.split("?")[0].replace(/\/{2,}/g, "/");
  track("page_view", { path });  // path only: query can hold reset tokens
  let view = ROUTES[path];
  const chapterMatch = path.match(/^\/chapter\/(\d+)$/);
  const notebookMatch = path.match(/^\/notebook\/(\d+)$/);
  const mistakeTopicMatch = path.match(/^\/mistakes\/topic\/(\d+)$/);
  if (mistakeTopicMatch) {
    const practiceFirst = new URLSearchParams(raw.split("?")[1] || "")
      .get("practice") === "1";
    view = () => viewMistakeTopic(parseInt(mistakeTopicMatch[1], 10), practiceFirst);
  }
  else if (chapterMatch) view = () => viewChapterPractice(parseInt(chapterMatch[1], 10));
  else if (notebookMatch) view = () => viewNotebookDetail(parseInt(notebookMatch[1], 10));
  else if (path === "/reset") {
    const token = new URLSearchParams(raw.split("?")[1] || "").get("token") || "";
    view = () => viewReset(token);
  }
  if (!view) view = () => {
    $app.innerHTML = emptyState("alert", "Page not found",
      "That link doesn't exist in PYQVerse. Check the address or head home.",
      "#/", "Back to home");
  };
  try { await view(); }
  catch (e) {
    $app.innerHTML = emptyState("alert", "Something went wrong", e.message, "#/", "Back to home");
  }
  renderChrome();
  window.scrollTo({ top: 0 });
}
document.addEventListener("input", e => {
  if (e.target.dataset && e.target.dataset.filter === "chips") filterExamChips(e.target);
  if (e.target.dataset && e.target.dataset.filter === "cards") filterExamCards(e.target);
});
window.addEventListener("hashchange", route_);
window.addEventListener("beforeunload", e => {
  if (MOCK && MOCK.left > 0 && !MOCK.submitting) { e.preventDefault(); e.returnValue = ""; }
});
loadMe().then(route_);

/* ---------- PWA install prompt ---------- */
(function () {
  const DISMISS_KEY = "pyqverse_install_dismissed_at";
  const DISMISS_DAYS = 14;
  let deferredPrompt = null;

  const isStandalone = () =>
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  const recentlyDismissed = () => {
    const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return at && Date.now() - at < DISMISS_DAYS * 24 * 3600 * 1000;
  };

  function hideBanner() {
    const el = document.getElementById("install-banner");
    if (el) el.remove();
  }

  function showBanner() {
    if (isStandalone() || recentlyDismissed() ||
        document.getElementById("install-banner")) return;
    const bar = document.createElement("div");
    bar.id = "install-banner";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", "Install PYQVerse app");
    bar.innerHTML =
      '<img src="/static/icons/icon-192.png" alt="" width="40" height="40">' +
      '<div class="install-text"><strong>Install PYQVerse</strong>' +
      '<span>On your home screen like an app, full-screen practice.</span></div>' +
      '<button class="btn install-btn" type="button">Install App</button>' +
      '<button class="install-close" type="button" aria-label="Dismiss">&times;</button>';
    document.body.appendChild(bar);

    bar.querySelector(".install-btn").addEventListener("click", async () => {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice.catch(() => null);
      deferredPrompt = null;
      if (choice && choice.outcome === "accepted") hideBanner();
      else {
        localStorage.setItem(DISMISS_KEY, String(Date.now()));
        hideBanner();
      }
    });
    bar.querySelector(".install-close").addEventListener("click", () => {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
      hideBanner();
    });
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    showBanner();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    hideBanner();
  });
})();
