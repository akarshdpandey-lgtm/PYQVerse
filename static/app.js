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
  bell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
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
  "Updates": "अपडेट", "Jobs · Dates · Results": "नौकरियाँ · तिथियाँ · परिणाम",
  "Job / Vacancy": "नौकरी / रिक्ति", "Exam date": "परीक्षा तिथि",
  "Admit card": "प्रवेश पत्र", "Result": "परिणाम",
  "Notification": "सूचना", "All updates": "सभी अपडेट",
  "All exams": "सभी परीक्षाएँ", "Exam / stream": "परीक्षा / स्ट्रीम",
  "Show expired": "समाप्त हुए दिखाएँ", "Expired": "समाप्त",
  "Closing soon": "जल्द बंद हो रहा है", "Upcoming": "आगामी",
  "Live": "चालू", "Last date:": "अंतिम तिथि:",
  "Result date": "परिणाम तिथि", "Admit card from": "प्रवेश पत्र से",
  "Date": "तिथि", "Posted": "प्रकाशित", "today": "आज",
  "day left": "दिन शेष", "days left": "दिन शेष",
  "Official source": "आधिकारिक स्रोत",
  "View official notice ↗": "आधिकारिक सूचना देखें ↗",
  "Only verified official notices for your exam — vacancies, exam dates, admit cards and results. Expired notices are marked clearly, never shown as live.":
    "आपकी परीक्षा की केवल सत्यापित आधिकारिक सूचनाएँ — रिक्तियाँ, परीक्षा तिथियाँ, प्रवेश पत्र और परिणाम। समाप्त सूचनाएँ साफ़ चिह्नित हैं, कभी चालू नहीं दिखाई जातीं।",
  "No updates here yet": "यहाँ अभी कोई अपडेट नहीं है",
  "No verified update for this exam right now. When an official notice comes, it will appear here with its source link.":
    "इस परीक्षा के लिए अभी कोई सत्यापित अपडेट नहीं है। जब आधिकारिक सूचना आएगी, वह यहाँ स्रोत लिंक के साथ दिखाई देगी।",
  "Practice PYQs meanwhile": "तब तक PYQ का अभ्यास करें",
  "Updates could not load": "अपडेट लोड नहीं हो सके",
  "Try again": "फिर प्रयास करें",
  "Latest updates": "ताज़ा अपडेट",
  "View all updates": "सभी अपडेट देखें",
  "Exam updates": "परीक्षा अपडेट",
  "Add update": "अपडेट जोड़ें", "Delete": "हटाएँ",
  "Category": "श्रेणी", "Title": "शीर्षक", "Summary": "सारांश",
  "Source name": "स्रोत का नाम", "Source URL (official https)":
    "स्रोत URL (आधिकारिक https)",
  "Posted date": "प्रकाशन तिथि", "Last date": "अंतिम तिथि",
  "Event date": "कार्यक्रम तिथि",
  "No updates yet. Add the first verified notice above.":
    "अभी कोई अपडेट नहीं है। ऊपर पहली सत्यापित सूचना जोड़ें।",
  "Update added.": "अपडेट जुड़ गया।",
  "Update deleted.": "अपडेट हटा दिया गया।",
  "Delete this update?": "यह अपडेट हटाएँ?",
  "Admin": "व्यवस्थापक", "Super Admin": "सुपर व्यवस्थापक",
  "Founder panel": "संस्थापक पैनल", "Total users": "कुल उपयोगकर्ता",
  "Signups today": "आज के पंजीकरण",
  "Total questions": "कुल प्रश्न",
  "Exams with questions": "प्रश्नों वाली परीक्षाएँ",
  "Attempts today": "आज के प्रयास",
  "Active users today": "आज सक्रिय उपयोगकर्ता",
  "Verified users": "सत्यापित उपयोगकर्ता",
  "Pending payment orders": "लंबित भुगतान आदेश",
  "System health": "सिस्टम स्थिति", "Database": "डेटाबेस",
  "Email service": "ईमेल सेवा", "Configured": "सेट है",
  "Not configured": "सेट नहीं है",
  "Email providers": "ईमेल प्रदाता", "Payments": "भुगतान",
  "Google login": "Google लॉगिन", "On": "चालू", "Off": "बंद",
  "Mode": "मोड", "Production": "प्रोडक्शन",
  "Development": "डेवलपमेंट", "Uptime": "चालू समय",
  "Total attempts": "कुल प्रयास", "Tests taken": "दिए गए टेस्ट",
  "Signups in the last 7 days": "पिछले 7 दिनों के पंजीकरण",
  "Year coverage": "वर्ष कवरेज", "Recent users": "हाल के उपयोगकर्ता",
  "Search users by name or email": "नाम या ईमेल से उपयोगकर्ता खोजें",
  "Name": "नाम", "Plan": "प्लान", "Attempts": "प्रयास",
  "Joined": "जुड़े", "Verified": "सत्यापित",
  "Not verified": "सत्यापित नहीं",
  "No users match your search.": "आपकी खोज से कोई उपयोगकर्ता नहीं मिला।",
  "Question bank by exam": "परीक्षा अनुसार प्रश्न-बैंक",
  "Exam": "परीक्षा", "Questions": "प्रश्न", "Hindi": "हिंदी",
  "Solutions": "हल", "Years": "वर्ष", "Subjects": "विषय",
  "Topics": "अध्याय", "Refresh": "ताज़ा करें",
  "Lock panel": "पैनल बंद करें",
  "Send OTP to my email": "मेरे ईमेल पर OTP भेजें",
  "Enter the 6-digit OTP": "6 अंकों का OTP दर्ज करें",
  "Verify and open panel": "सत्यापित करके पैनल खोलें",
  "Resend OTP": "OTP फिर भेजें",
  "This panel is only for the founder account.":
    "यह पैनल केवल संस्थापक खाते के लिए है।",
  "Log in with the founder account, then verify the OTP sent to that email.":
    "संस्थापक खाते से लॉग इन करें, फिर उस ईमेल पर भेजा OTP सत्यापित करें।",
  "Admin access only": "केवल व्यवस्थापक पहुँच",
  "Your account does not have admin access.":
    "आपके खाते को व्यवस्थापक पहुँच नहीं है।",
  "The OTP is valid for 10 minutes. The panel stays unlocked for 2 hours on this tab.":
    "OTP 10 मिनट तक मान्य है। यह पैनल इस टैब में 2 घंटे तक खुला रहेगा।",
  "Loading admin panel…": "व्यवस्थापक पैनल लोड हो रहा है…",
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
  "PYQVerse — Previous-Year Questions for 71 Indian Exams | GATE · JEE · NEET · UPSC · SSC":
    "PYQVerse — 71 भारतीय परीक्षाओं के पिछले वर्षों के प्रश्न | GATE · JEE · NEET · UPSC · SSC",
  "Practice": "अभ्यास", "Daily challenge": "रोज़ की चुनौती",
  "Mock tests": "मॉक टेस्ट", "Full papers": "पूरे पेपर",
  "Revise": "दोहराएँ", "Question library": "प्रश्न लाइब्रेरी",
  "Create free account": "मुफ़्त खाता बनाएँ",
  "Privacy Policy": "गोपनीयता नीति",
  "Previous-year questions with solutions for 71 Indian exams — GATE, JEE, NEET, UPSC, SSC, Banking, State PSC and more — revised with spaced repetition, not random scrolling.":
    "71 भारतीय परीक्षाओं — GATE, JEE, NEET, UPSC, SSC, बैंकिंग, राज्य PSC और अन्य — के पिछले वर्षों के प्रश्न हल सहित, अंतराल-दोहराव से दोहराए गए, बेतरतीब स्क्रॉलिंग से नहीं।",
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
  "Every subject split into chapters with real counts — practice one chapter at a time and watch progress fill up.":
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
  "Filters": "छँटाई", "Clear all": "सभी साफ़ करें",
  "Show questions": "प्रश्न दिखाएँ", "Sort by": "क्रम",
  "Newest first": "नए पहले", "Oldest first": "पुराने पहले",
  "Chapter-wise": "अध्याय के अनुसार",
  "Subject (A-Z)": "विषय (A-Z)",
  "Subject-wise group": "विषय अनुसार समूह",
  "Difficulty: easy first": "कठिनाई: आसान पहले",
  "Search questions — entropy, pendulum…": "प्रश्न खोजें — entropy, pendulum…",
  "Exam": "परीक्षा", "Subject": "विषय", "Chapter": "अध्याय",
  "Topic": "विषय-वस्तु", "Session": "सत्र", "Shift": "शिफ़्ट",
  "Paper": "पेपर", "Question type": "प्रश्न का प्रकार",
  "My progress": "मेरी प्रगति", "Attempted": "प्रयास किए",
  "Not attempted": "प्रयास नहीं किए", "Bookmarked": "बुकमार्क किए",
  "Got wrong": "गलत हुए", "Got right": "सही हुए",
  "Numerical": "संख्यात्मक",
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
  "Weakest:": "सबसे कमज़ोर:", "practice this chapter →": "इस अध्याय का अभ्यास करें →",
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
  ". Pick a chapter and practice its PYQs one by one — solution after you answer.":
    "। अध्याय चुनें और उसके PYQ एक-एक करके हल करें — उत्तर के बाद हल।",
  "chapters ·": "अध्याय ·", "PYQs": "PYQ", "attempted": "प्रयास किए",
  "easy ·": "आसान ·", "hard": "कठिन",
  "correct so far": "अब तक सही", "Practice": "अभ्यास करें",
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
  "practice →": "अभ्यास करें →",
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
  [/^Load more \(([\d,]+) left\)$/, "और लोड करें ($1 बचे)"],
  [/^([\d,]+) questions? match$/, "$1 प्रश्न मिले"],
  [/^Show ([\d,]+) questions$/, "$1 प्रश्न दिखाएँ"],
  [/^Search (.+)…$/, (m) => "खोजें: " +
    (I18N_HI[m[1]] || I18N_HI[m[1][0].toUpperCase() + m[1].slice(1)] || m[1]) + "…"],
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
  [/^· (\d+) subjects? · (\d+) topics?$/, "· $1 विषय · $2 विषय-वस्तु"],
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
/* Exam-first UX: one target exam, found by search — never 85 at once. */
const POPULAR_EXAMS = ["SSC-CGL","UPSC-CSE","MPPSC","NEET","JEE-MAIN","GATE-CS","GATE-DA","BANKING","RRB-NTPC","SSC-CHSL","UPSC-NDA","NDA","CDS"];
function guestExamId(){ try{return parseInt(localStorage.getItem("pyqverse_exam_id")||"",10)||null;}catch(e){return null;} }
function myExamId(){ return (USER && USER.target_exam_id) || guestExamId(); }
function popularExams(exams){
  const avail=(exams||EXAMS||[]).filter(e=>e.questions>0);
  const picked=[];
  POPULAR_EXAMS.forEach(c=>{const e=avail.find(x=>x.code===c); if(e&&!picked.includes(e))picked.push(e);});
  avail.slice().sort((a,b)=>b.questions-a.questions).forEach(e=>{if(picked.length<11&&!picked.includes(e))picked.push(e);});
  return picked.slice(0,11);
}
function examSearchHtml(id){
  return `<div class="exam-find" id="${id}">
    <input type="search" class="exam-search exam-find-input" autocomplete="off"
      placeholder="Search your exam — GATE DA, MPPSC, SSC CGL, NEET…"
      aria-label="Search your exam">
    <p class="muted small exam-find-label">Popular exams</p>
    <div class="exam-find-results" role="listbox" aria-label="Exam results"></div>
  </div>`;
}
function bindExamSearch(rootId, exams, onPick){
  const root=document.getElementById(rootId); if(!root) return;
  const input=root.querySelector(".exam-find-input");
  const label=root.querySelector(".exam-find-label");
  const box=root.querySelector(".exam-find-results");
  const avail=(exams||[]).filter(e=>e.questions>0);
  const render=list=>{
    box.innerHTML=list.length?list.map(e=>`<button type="button" class="exam-find-item" data-exam-pick="${e.id}">
      <span><b>${esc(e.code)}</b><small>${esc(e.name.replace(/\s*\(.*\)/,""))}</small></span>
      <span class="exam-find-count">${fmt(e.questions)} PYQs</span></button>`).join("")
      :`<p class="muted">No exam matches. Try a shorter name — MPPSC, SSC, NEET…</p>`;
    box.querySelectorAll("[data-exam-pick]").forEach(b=>b.onclick=()=>{
      const e=avail.find(x=>x.id==b.dataset.examPick); if(e) onPick(e);});
  };
  render(popularExams(avail));
  input.addEventListener("input",()=>{
    const q=input.value.trim().toLowerCase();
    if(!q){label.textContent="Popular exams"; render(popularExams(avail)); return;}
    label.textContent="Search results";
    const norm=s=>s.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
    const nq=norm(q), compact=nq.replace(/ /g,"");
    render(avail.filter(e=>{
        const hay=norm(e.code+" "+e.name+" "+(e.category||""));
        return hay.includes(nq)||hay.replace(/ /g,"").includes(compact);
      })
      .sort((a,b)=>b.questions-a.questions).slice(0,20));
  });
}
async function saveMyExam(exam){
  try{localStorage.setItem("pyqverse_exam_id",String(exam.id));}catch(e){}
  if(USER){
    const r=await api("/api/goal",{method:"POST",body:JSON.stringify({target_exam_id:exam.id})});
    if(r.user) USER=r.user; else USER.target_exam_id=exam.id;
  }
}
async function viewChooseExam(){
  $app.innerHTML=`<div class="auth-wrap" style="max-width:640px"><div class="card">
    <p class="eyebrow">One quick step</p>
    <h1 style="font-size:1.8rem">Which exam are you preparing for?</h1>
    <p class="muted">Search and pick your exam. PYQVerse will open its PYQs, chapters and mocks first — no long list of 85 exams.</p>
    ${examSearchHtml("chooseExamFind")}
    <p class="small muted" style="margin-top:1rem">You can change your exam anytime from your dashboard.
    <a href="#/" id="chooseLater">Skip for now</a></p>
  </div></div>`;
  const exams=await loadExams();
  bindExamSearch("chooseExamFind",exams,async e=>{
    try{await saveMyExam(e); toast(e.code+" set as your exam ✓");
      location.hash="#/"; route_();
    }catch(err){toast(err.message);}
  });
  const later=document.getElementById("chooseLater");
  if(later) later.onclick=()=>{try{sessionStorage.setItem("pyqverse_exam_later","1");}catch(e){}};
}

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
  ["/daily", "Daily", "calendar"], ["/updates", "Updates", "bell"],
  ["/revision", "Revision", "refresh"],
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
  const navItems = (USER && USER.is_super_admin)
    ? NAV.concat([["/admin", "Admin", "target"]]) : NAV;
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
    sheet.innerHTML = navItems.map(([p, label, ico]) =>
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
      (USER.is_super_admin
        ? `<a class="btn small" href="#/admin">Admin</a>` : "") +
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
      if (typeof setAdminToken === "function") setAdminToken(null);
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
    (q.chapter ? `<span class="tag">${esc(q.chapter)}</span>` : "") +
    (q.year ? `<span class="tag">${esc(q.year)}</span>` : "") +
    (q.session ? `<span class="tag">${esc(q.session)}</span>` : "") +
    (q.shift ? `<span class="tag">${esc(q.shift)}</span>` : "") +
    (q.paper ? `<span class="tag">${esc(q.paper)}</span>` : "") +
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
      <div class="phone phone-back"><img src="/static/img/app-notes.png" alt="" loading="lazy"></div>
      <div class="phone phone-main"><img src="/static/img/app-daily.png" alt="PYQVerse daily challenge on a phone"></div>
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
        <h3>Chapter-wise PYQs</h3><p>Every subject split into chapters with real counts — practice one chapter at a time and watch progress fill up.</p></a>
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
  ${examSearchHtml("homeExamFind")}
  `;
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
  bindExamSearch("homeExamFind", ov.exams, async e => {
    try{await saveMyExam(e);}catch(err){}
    location.hash = "#/chapters?exam=" + e.id; route_();
  });
}

async function viewDashboard() {
  if (USER && !USER.target_exam_id && !guestExamId()
      && !sessionStorage.getItem("pyqverse_exam_later")) return viewChooseExam();
  $app.innerHTML = `<div class="skel"></div><div class="skel" style="margin-top:1rem"></div>`;
  const [stats, today, exams, daily] = await Promise.all([
    api("/api/stats"), api("/api/study/today"), loadExams(),
    api("/api/daily").catch(() => null)]);
  const studied = today.topics;
  const updHtml = await dashboardUpdatesHtml(exams);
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
    ${updHtml}
    ${(()=>{const t=exams.find(e=>e.id==myExamId()); return t?`<div class="card exam-banner" style="margin-top:1rem">
      <div><p class="eyebrow" style="margin:0">Your exam</p>
      <h3 style="margin:.2rem 0">${esc(t.code)} · ${fmt(t.questions)} PYQs</h3>
      <p class="muted small" style="margin:0">${esc(t.name.replace(/\s*\(.*\)/,""))} — chapters, library and mocks open for this exam first.</p></div>
      <div class="exam-banner-actions">
        <a class="btn" href="#/chapters">Chapters</a>
        <a class="btn secondary" href="#/library?exam=${t.id}">PYQs</a>
        <a class="btn secondary" href="#/mock">Mock</a>
        <a class="btn ghost" href="#/choose-exam">Change exam</a>
      </div></div>`:`<div class="card exam-banner" style="margin-top:1rem"><div>
      <h3 style="margin:.2rem 0">Which exam are you preparing for?</h3>
      <p class="muted small" style="margin:0">Pick once, PYQVerse opens that exam first.</p></div>
      <a class="btn" href="#/choose-exam">Choose exam</a></div>`;})()}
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

/* ---------------- PYQ Library: PW-style faceted filters ----------------
   Exam -> Subject -> Chapter -> Topic cascade, year/session/shift/paper,
   difficulty, type, personal status, sort + search. Facet counts come
   from /api/filters (live, other-filters-applied); chapter/session/
   shift/paper sections appear only when the bank really has that data.
   Filter state lives in the URL hash query so refresh/share keeps it. */
const LIB_DIMS = ["exam", "subject", "chapter", "topic", "year", "session",
  "shift", "paper", "difficulty", "type", "status"];
let LIB = null;            // current filter state (arrays of strings)
let LIB_FACETS = null;     // last /api/filters payload
let LIB_LABELS = {};       // "dim:value" -> display label (for chips)
let LIB_SEQ = 0;           // race guard for overlapping loads
let LIB_OFFSET = 0;

function libDefaultState() {
  const st = { q: "", sort: "newest" };
  LIB_DIMS.forEach(d => { st[d] = []; });
  return st;
}
function libParseHash() {
  const raw = location.hash.replace(/^#/, "");
  const qs = raw.split("?")[1] || "";
  const p = new URLSearchParams(qs);
  const st = libDefaultState();
  LIB_DIMS.forEach(d => {
    const v = p.get(d);
    if (v) st[d] = v.split(",").map(x => x.trim()).filter(Boolean);
  });
  st.q = p.get("q") || "";
  if (["newest", "oldest", "chapter", "difficulty", "subject",
       "subject_group"].includes(p.get("sort")))
    st.sort = p.get("sort");
  return st;
}
function libParams(st) {
  const p = new URLSearchParams();
  LIB_DIMS.forEach(d => { if (st[d].length) p.set(d, st[d].join(",")); });
  if (st.q) p.set("q", st.q);
  if (st.sort && st.sort !== "newest") p.set("sort", st.sort);
  return p;
}
function libSyncUrl() {
  const p = libParams(LIB).toString();
  history.replaceState(null, "", "#/library" + (p ? "?" + p : ""));
}
function libActiveCount() {
  return LIB_DIMS.reduce((a, d) => a + LIB[d].length, 0) + (LIB.q ? 1 : 0);
}
const LIB_DIFF_LABEL = { "1": "Easy", "2": "Medium", "3": "Hard" };
const LIB_TYPE_LABEL = { MCQ: "MCQ", NAT: "Numerical" };
const LIB_STATUS_LABEL = {
  attempted: "Attempted", unattempted: "Not attempted",
  bookmarked: "Bookmarked", wrong: "Got wrong", correct: "Got right",
};
function libLabel(dim, value) {
  if (dim === "difficulty") return LIB_DIFF_LABEL[value] || value;
  if (dim === "type") return LIB_TYPE_LABEL[value] || value;
  if (dim === "status") return LIB_STATUS_LABEL[value] || value;
  return LIB_LABELS[dim + ":" + value] || value;
}

async function viewLibrary() {
  const exams = await loadExams();
  LIB = libParseHash();
  if (!LIB.exam.length) {
    const mine = exams.find(e => e.id == myExamId() && e.questions > 0);
    const jee = exams.find(e => e.code === "JEE-MAIN" && e.questions > 0);
    const first = mine || jee || availableExams()[0];
    if (first) LIB.exam = [String(first.id)];
  }
  if (!USER) LIB.status = [];
  exams.forEach(e => { LIB_LABELS["exam:" + e.id] = e.name; });
  const total = exams.reduce((a, e) => a + e.questions, 0);
  $app.innerHTML = `
    <p class="eyebrow">${fmt(total)} curated questions · solution after you attempt</p>
    <h1>PYQ Library</h1>
    <p class="muted">Browsing is free for guests. ${USER
      ? "Checking an answer saves it to your revision schedule."
      : '<a href="#/register">Create a free account</a> to save attempts, bookmarks and mistakes.'}</p>
    <div class="lib-layout">
      <aside class="lib-side" id="libSide" aria-label="Filters">
        <div class="lib-side-head">
          <h2>Filters</h2>
          <button class="btn ghost small" id="libClearSide" type="button">Clear all</button>
          <button class="lib-close" id="libClose" type="button" aria-label="Close filters">×</button>
        </div>
        <div id="libFacets"><div class="skel"></div></div>
        <div class="lib-sheet-foot">
          <button class="btn" id="libApply" type="button">Show questions</button>
        </div>
      </aside>
      <div class="lib-scrim" id="libScrim" hidden></div>
      <section class="lib-main">
        <div class="lib-toolbar card">
          <button class="btn secondary lib-filter-btn" id="libOpen" type="button">
            Filters <span class="lib-badge" id="libBadge" hidden></span></button>
          <div class="lib-search">
            <input type="search" id="libQ" placeholder="Search questions — entropy, pendulum…"
              aria-label="Search questions" value="${esc(LIB.q)}">
          </div>
          <div class="lib-sort">
            <label class="flabel" for="libSort">Sort by</label>
            <select id="libSort">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="chapter">Chapter-wise</option>
              <option value="subject">Subject (A-Z)</option>
              <option value="subject_group">Subject-wise group</option>
              <option value="difficulty">Difficulty: easy first</option>
            </select>
          </div>
        </div>
        <div class="lib-chips" id="libChips"></div>
        <p class="lib-count muted small" id="libCount" aria-live="polite"></p>
        <div id="libList"><div class="skel"></div></div>
      </section>
    </div>`;
  document.getElementById("libSort").value = LIB.sort;
  const side = document.getElementById("libSide");
  const scrim = document.getElementById("libScrim");
  const openSheet = open => {
    side.classList.toggle("open", open);
    scrim.hidden = !open;
    document.body.classList.toggle("lib-lock", open);
  };
  document.getElementById("libOpen").onclick = () => openSheet(true);
  document.getElementById("libClose").onclick = () => openSheet(false);
  document.getElementById("libApply").onclick = () => openSheet(false);
  scrim.onclick = () => openSheet(false);
  document.getElementById("libClearSide").onclick = () => libClearAll();
  let searchTimer = null;
  document.getElementById("libQ").addEventListener("input", e => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      LIB.q = e.target.value.trim();
      libRefresh();
    }, 350);
  });
  document.getElementById("libSort").onchange = e => {
    LIB.sort = e.target.value;
    libSyncUrl();
    libLoadQuestions(false);
  };
  libSyncUrl();
  await libRefresh();
}

function libClearAll() {
  LIB = libDefaultState();
  const q = document.getElementById("libQ");
  if (q) q.value = "";
  const sort = document.getElementById("libSort");
  if (sort) sort.value = "newest";
  libRefresh();
}

async function libRefresh() {
  libSyncUrl();
  libRenderChips();
  const seq = ++LIB_SEQ;
  try {
    const facets = await api("/api/filters?" + libParams(LIB).toString());
    if (seq !== LIB_SEQ) return;
    LIB_FACETS = facets;
    libRenderFacets();
  } catch (e) { /* keep previous facets; question load reports errors */ }
  await libLoadQuestions(false, seq);
}

async function libLoadQuestions(more, seq) {
  seq = seq || ++LIB_SEQ;
  const list = document.getElementById("libList");
  if (!list) return;
  if (!more) { LIB_OFFSET = 0; list.innerHTML = `<div class="skel"></div>`; }
  const p = libParams(LIB);
  p.set("limit", "20");
  p.set("offset", String(LIB_OFFSET));
  try {
    const r = await api("/api/questions?" + p.toString());
    if (seq !== LIB_SEQ || !document.getElementById("libList")) return;
    const countEl = document.getElementById("libCount");
    if (countEl) countEl.textContent =
      `${fmt(r.count)} question${r.count === 1 ? "" : "s"} match`;
    const apply = document.getElementById("libApply");
    if (apply) apply.textContent = `Show ${fmt(r.count)} questions`;
    if (!more) {
      list.innerHTML = "";
      if (!r.count) {
        list.innerHTML = emptyState("book", "No questions match those filters",
          "Try clearing a filter or picking a different topic — the bank is curated and growing, so some corners are still thin.",
          null, null);
      }
    }
    const oldBtn = document.getElementById("libMore");
    if (oldBtn) oldBtn.remove();
    r.questions.forEach(q => list.appendChild(practiceCard(q,
      { showBookmark: !!USER, demo: !USER })));
    LIB_OFFSET += r.questions.length;
    if (r.has_more) {
      const btn = document.createElement("button");
      btn.className = "btn secondary lib-more";
      btn.id = "libMore";
      btn.textContent = `Load more (${fmt(r.count - LIB_OFFSET)} left)`;
      btn.onclick = () => libLoadQuestions(true);
      list.appendChild(btn);
    }
  } catch (e) {
    if (seq === LIB_SEQ) list.innerHTML = `<p class="err">${esc(e.message)}</p>`;
  }
}

function libFacetSection(dim, title, options, opts) {
  opts = opts || {};
  if (!options.length && !LIB[dim].length) return "";
  // Selected values with zero live count still render (so they can be
  // unchecked) - with their real 0, never an invented number.
  const seen = new Set(options.map(o => String(o.value)));
  LIB[dim].forEach(v => {
    if (!seen.has(String(v)))
      options.push({ value: v, label: libLabel(dim, v), n: 0 });
  });
  options.forEach(o => { LIB_LABELS[dim + ":" + o.value] = o.label; });
  const rows = options.map(o => {
    const on = LIB[dim].includes(String(o.value));
    return `<label class="lib-opt ${on ? "on" : ""}" data-search="${esc(String(o.label).toLowerCase())}">
      <input type="checkbox" data-dim="${dim}" value="${esc(o.value)}" ${on ? "checked" : ""}>
      <span class="lib-opt-name">${esc(o.label)}</span>
      <span class="lib-opt-n">${fmt(o.n)}</span></label>`;
  }).join("");
  const search = opts.searchable && options.length > 8
    ? `<input type="search" class="lib-facet-search" placeholder="Search ${esc(title.toLowerCase())}…"
         aria-label="Search ${esc(title)}" data-facet-search="${dim}">` : "";
  return `<details class="lib-sec" ${opts.open === false ? "" : "open"} data-sec="${dim}">
    <summary>${esc(title)}${LIB[dim].length
      ? ` <span class="lib-sec-n">${LIB[dim].length}</span>` : ""}</summary>
    ${search}<div class="lib-opts">${rows}</div></details>`;
}

function libRenderFacets() {
  const box = document.getElementById("libFacets");
  if (!box || !LIB_FACETS) return;
  const f = LIB_FACETS;
  const byName = (a, b) => String(a.label).localeCompare(String(b.label));
  box.innerHTML =
    libFacetSection("exam", "Exam",
      f.exams.map(e => ({ value: e.id, label: e.name, n: e.n }))
        .sort((a, b) => (LIB.exam.includes(String(b.value)) -
          LIB.exam.includes(String(a.value))) || byName(a, b)),
        { searchable: true }) +
    libFacetSection("subject", "Subject",
      f.subjects.map(s => ({ value: s.id, label: s.name, n: s.n }))) +
    libFacetSection("chapter", "Chapter",
      f.chapters.map(c => ({ value: c.name, label: c.name, n: c.n })),
      { searchable: true }) +
    libFacetSection("topic", "Topic",
      f.topics.map(t => ({ value: t.id, label: t.name, n: t.n })),
      { searchable: true }) +
    libFacetSection("year", "Year",
      f.years.map(y => ({ value: y.year, label: String(y.year), n: y.n }))) +
    libFacetSection("session", "Session",
      f.sessions.map(s => ({ value: s.name, label: s.name, n: s.n }))) +
    libFacetSection("shift", "Shift",
      f.shifts.map(s => ({ value: s.name, label: s.name, n: s.n }))) +
    libFacetSection("paper", "Paper",
      f.papers.map(s => ({ value: s.name, label: s.name, n: s.n }))) +
    libFacetSection("difficulty", "Difficulty",
      f.difficulties.map(d => ({
        value: d.difficulty, label: LIB_DIFF_LABEL[d.difficulty] || d.difficulty,
        n: d.n }))) +
    libFacetSection("type", "Question type",
      f.types.map(t => ({
        value: t.type, label: LIB_TYPE_LABEL[t.type] || t.type, n: t.n }))) +
    (USER ? libFacetSection("status", "My progress",
      f.status.map(s => ({
        value: s.status, label: LIB_STATUS_LABEL[s.status] || s.status,
        n: s.n }))) : "");
  box.querySelectorAll("input[data-dim]").forEach(cb => {
    cb.onchange = () => libToggle(cb.dataset.dim, cb.value, cb.checked);
  });
  box.querySelectorAll("[data-facet-search]").forEach(inp => {
    inp.addEventListener("input", () => {
      const q = inp.value.trim().toLowerCase();
      inp.closest(".lib-sec").querySelectorAll(".lib-opt").forEach(row => {
        row.style.display =
          (!q || row.dataset.search.includes(q)) ? "" : "none";
      });
    });
  });
}

function libToggle(dim, value, on) {
  value = String(value);
  if (dim === "exam") {
    // One exam at a time (PW-style); switching exam resets the cascade.
    LIB.exam = on ? [value] : [];
    LIB.subject = []; LIB.chapter = []; LIB.topic = [];
    LIB.session = []; LIB.shift = []; LIB.paper = [];
  } else {
    LIB[dim] = on ? [...new Set([...LIB[dim], value])]
                  : LIB[dim].filter(v => v !== value);
    if (dim === "subject") LIB.topic = [];
    if (dim === "chapter") LIB.topic = [];
  }
  libRefresh();
}

function libRenderChips() {
  const box = document.getElementById("libChips");
  const badge = document.getElementById("libBadge");
  const n = libActiveCount();
  if (badge) { badge.hidden = !n; badge.textContent = n; }
  if (!box) return;
  let html = "";
  LIB_DIMS.forEach(dim => {
    LIB[dim].forEach(v => {
      html += `<button class="chip sel lib-chip" type="button"
        data-chip-dim="${dim}" data-chip-value="${esc(v)}"
        aria-label="Remove filter ${esc(libLabel(dim, v))}">
        ${esc(libLabel(dim, v))} <span aria-hidden="true">×</span></button>`;
    });
  });
  if (LIB.q) {
    html += `<button class="chip sel lib-chip" type="button" data-chip-q="1"
      aria-label="Remove search">“${esc(LIB.q)}” <span aria-hidden="true">×</span></button>`;
  }
  if (n > 1)
    html += `<button class="chip lib-chip-clear" type="button" id="libClearChips">Clear all</button>`;
  box.innerHTML = html;
  box.querySelectorAll("[data-chip-dim]").forEach(b => {
    b.onclick = () => libToggle(b.dataset.chipDim, b.dataset.chipValue, false);
  });
  const qChip = box.querySelector("[data-chip-q]");
  if (qChip) qChip.onclick = () => {
    LIB.q = "";
    const inp = document.getElementById("libQ");
    if (inp) inp.value = "";
    libRefresh();
  };
  const clear = document.getElementById("libClearChips");
  if (clear) clear.onclick = () => libClearAll();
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
      <a href="#/chapter/${a.weak_chapters[0].topic_id}">practice this chapter →</a></p>` : ""}</div>`;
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
  const qExam = parseInt(new URLSearchParams((location.hash.split("?")[1]||"")).get("exam")||"",10);
  if (qExam && exams.some(e => e.id == qExam && e.questions > 0)) CH.exam = qExam;
  if (!CH.exam || !exams.some(e => e.id == CH.exam && e.questions > 0))
    CH.exam = myExamId() || (availableExams()[0] || exams[0] || {}).id;
  const data = await api("/api/chapters?exam_id=" + CH.exam);
  const exam = data.exams[0] || { subjects: [] };
  let html = `<p class="eyebrow">Subject → chapter → practice</p><h1>Chapter-wise PYQs</h1>
    <p class="muted">Real question counts per chapter${USER ? ", with your progress on each" : ""}.
    Pick a chapter and practice its PYQs one by one — solution after you answer.</p>
    <div class="card" style="margin-bottom:1rem">
      <p class="muted small" style="margin:0 0 .4rem">Showing <b>${esc((exams.find(e=>e.id==CH.exam)||{}).code||"")}</b> chapters. Search to switch exam:</p>
      ${examSearchHtml("chapterExamFind")}
    </div>`;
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
        <a class="btn small" href="#/chapter/${c.id}">Practice</a></div>`).join("") +
      `</div></div>`;
  });
  $app.innerHTML = html;
  bindExamSearch("chapterExamFind", exams, async e => {
    CH.exam = e.id; try{await saveMyExam(e);}catch(err){}
    location.hash = "#/chapters?exam=" + e.id; viewChapters();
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
        · <a href="#/chapter/${w.topic_id}">practice →</a></span>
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
  if (USER && !USER.target_exam_id && guestExamId()) {
    api("/api/goal",{method:"POST",body:JSON.stringify({target_exam_id:guestExamId()})})
      .then(r=>{if(r.user)USER=r.user;}).catch(()=>{});
  }
  toast(msg);
  let dest = (USER && !USER.target_exam_id && !guestExamId()) ? "#/choose-exam" : "#/";
  try {
    if (sessionStorage.getItem("pyqverse_admin_return")) {
      sessionStorage.removeItem("pyqverse_admin_return");
      if (USER && USER.is_super_admin) dest = "#/admin";
    }
  } catch (e) { /* storage unavailable */ }
  location.hash = dest;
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

/* ---------------- Stream-wise Updates ----------------
   Jobs, exam dates, admit cards, results and notifications for the
   exam/stream the student picked. Server decides expired vs live
   from real dates; expired cards are greyed, badged and pushed last,
   so an old vacancy never reads as a current opportunity. */
const UPDATE_CAT_LABEL = {
  job: "Job / Vacancy", exam_date: "Exam date",
  admit_card: "Admit card", result: "Result",
  notification: "Notification",
};
function updateTitle(u) {
  return (currentLang === "hi" && u.title_hi) ? u.title_hi : u.title;
}
function updateSummary(u) {
  return (currentLang === "hi" && u.summary_hi) ? u.summary_hi
    : (u.summary || "");
}
function fmtDateIN(iso) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  if (isNaN(d)) return iso;
  return d.toLocaleDateString(currentLang === "hi" ? "hi-IN" : "en-IN",
    { day: "numeric", month: "short", year: "numeric" });
}
function updateStatusBadge(u) {
  if (u.status === "expired")
    return `<span class="tag upd-expired">Expired</span>`;
  if (u.status === "closing_soon")
    return `<span class="tag upd-closing">Closing soon</span>`;
  if (u.status === "upcoming")
    return `<span class="tag upd-upcoming">Upcoming</span>`;
  return `<span class="tag upd-live">Live</span>`;
}
function updateCardHtml(u, compact) {
  const title = updateTitle(u);
  const summary = updateSummary(u);
  const hi = currentLang === "hi";
  const dates = [];
  if (u.last_date) dates.push(
    `<span><b>${hi ? "अंतिम तिथि:" : "Last date:"}</b> ${esc(fmtDateIN(u.last_date))}` +
    (u.days_left != null && u.days_left >= 0
      ? ` <span class="muted">(${u.days_left === 0
          ? (hi ? "आज" : "today")
          : u.days_left + (hi ? " दिन शेष"
            : u.days_left === 1 ? " day left" : " days left")})</span>`
      : "") + `</span>`);
  if (u.event_date) dates.push(
    `<span><b>${u.category === "exam_date"
        ? (hi ? "परीक्षा तिथि:" : "Exam date:")
        : u.category === "result"
        ? (hi ? "परिणाम तिथि:" : "Result date:")
        : u.category === "admit_card"
        ? (hi ? "प्रवेश पत्र:" : "Admit card from:")
        : (hi ? "तिथि:" : "Date:")}</b> ${esc(fmtDateIN(u.event_date))}</span>`);
  if (u.posted_date) dates.push(
    `<span class="muted">${hi ? "प्रकाशित" : "Posted"} ${esc(fmtDateIN(u.posted_date))}</span>`);
  return `<article class="card upd-card${u.status === "expired"
      ? " is-expired" : ""}${compact ? " upd-compact" : ""}">
    <div class="upd-top">
      <span class="tag exam" data-no-i18n>${esc(u.exam_code)}</span>
      <span class="tag upd-cat upd-cat-${esc(u.category)}">${
        esc(UPDATE_CAT_LABEL[u.category] || u.category)}</span>
      ${updateStatusBadge(u)}
    </div>
    <h3 class="upd-title" data-no-i18n>${esc(title)}</h3>
    ${summary && !compact
      ? `<p class="upd-summary" data-no-i18n>${esc(summary)}</p>` : ""}
    <div class="upd-dates small">${dates.join("")}</div>
    <div class="upd-foot">
      <span class="small muted">${u.source_name
        ? `<span data-no-i18n>${esc(u.source_name)}</span>`
        : "Official source"}</span>
      <a class="btn secondary small" href="${esc(u.source_url)}"
        target="_blank" rel="noopener noreferrer">View official notice ↗</a>
    </div>
  </article>`;
}
let UPD = { exam: null, category: "", expired: false };
async function viewUpdates() {
  $app.innerHTML = `<div class="skel"></div>
    <div class="skel" style="margin-top:1rem"></div>`;
  const exams = await loadExams().catch(() => []);
  if (UPD.exam === null) {
    let saved = null;
    try { saved = localStorage.getItem("pyqverse_updates_exam"); }
    catch (e) { /* storage unavailable */ }
    const target = USER && USER.target_exam_id
      ? exams.find(e => e.id == USER.target_exam_id) : null;
    UPD.exam = saved || (target ? target.code : "");
  }
  const params = new URLSearchParams();
  if (UPD.exam) params.set("exam", UPD.exam);
  if (UPD.category) params.set("category", UPD.category);
  if (UPD.expired) params.set("include_expired", "1");
  params.set("limit", "100");
  let data;
  try { data = await api("/api/updates?" + params.toString()); }
  catch (e) {
    $app.innerHTML = emptyState("alert", "Updates could not load",
      e.message, "#/updates", "Try again");
    return;
  }
  const families = data.families || [];
  const examOpts = `<option value="">All exams</option>` +
    families.map(f => `<option value="${esc(f.code)}" ${
      UPD.exam === f.code ? "selected" : ""}>${esc(f.name)}</option>`
    ).join("") +
    categoryGroups().map(cat =>
      `<optgroup label="${esc(cat.name)}">` + cat.exams.map(e =>
        `<option value="${esc(e.code)}" ${
          UPD.exam === e.code ? "selected" : ""}>${esc(e.name)}</option>`
      ).join("") + `</optgroup>`).join("");
  const catChips = [["", "All updates"]]
    .concat(Object.entries(UPDATE_CAT_LABEL))
    .map(([v, label]) =>
      `<button type="button" class="chip ${UPD.category === v
        ? "sel" : ""}" data-upd-cat="${esc(v)}">${esc(label)}</button>`)
    .join("");
  const list = data.updates.length
    ? `<div class="grid cols2 upd-grid">${data.updates.map(u =>
        updateCardHtml(u)).join("")}</div>`
    : emptyState("calendar", "No updates here yet",
        "No verified update for this exam right now. When an official " +
        "notice comes, it will appear here with its source link.",
        "#/chapters", "Practice PYQs meanwhile");
  $app.innerHTML = `
    <p class="eyebrow">Jobs · Dates · Results</p>
    <h1>${currentLang === "hi" ? "अपडेट" : "Updates"}${
      data.selected_exam_name
      ? ` <span class="upd-for">${currentLang === "hi" ? "—" : "for"} <span data-no-i18n>${
          esc(data.selected_exam_name)}</span>${currentLang === "hi"
          ? " के लिए" : ""}</span>` : ""}</h1>
    <p class="muted upd-intro">Only verified official notices for your
      exam — vacancies, exam dates, admit cards and results. Expired
      notices are marked clearly, never shown as live.</p>
    <div class="toolbar upd-toolbar">
      <div><label class="flabel" for="updExam">Exam / stream</label>
        <select id="updExam">${examOpts}</select></div>
      <div class="shrink upd-expired-toggle">
        <label class="upd-check"><input type="checkbox" id="updExpired"
          ${UPD.expired ? "checked" : ""}> Show expired</label></div>
    </div>
    <div class="upd-cats">${catChips}</div>
    <p class="small muted">${data.total} ${currentLang === "hi"
      ? "अपडेट" : "update" + (data.total === 1 ? "" : "s")}${
      data.expired_count && !UPD.expired
      ? ` · ${data.expired_count} ${currentLang === "hi"
          ? "समाप्त छिपे हैं" : "expired hidden"}` : ""}</p>
    ${list}`;
  document.getElementById("updExam").onchange = (e) => {
    UPD.exam = e.target.value;
    try { localStorage.setItem("pyqverse_updates_exam", UPD.exam); }
    catch (err) { /* storage unavailable */ }
    viewUpdates();
  };
  document.getElementById("updExpired").onchange = (e) => {
    UPD.expired = e.target.checked; viewUpdates();
  };
  $app.querySelectorAll("[data-upd-cat]").forEach(btn => {
    btn.onclick = () => { UPD.category = btn.dataset.updCat; viewUpdates(); };
  });
}
async function dashboardUpdatesHtml(exams) {
  /* Latest 3 updates for the student's target exam (all exams when
     none chosen). Never breaks the dashboard if it fails. */
  try {
    const target = USER && USER.target_exam_id
      ? (exams || []).find(e => e.id == USER.target_exam_id) : null;
    const q = target ? "?exam=" + encodeURIComponent(target.code) +
      "&limit=3" : "?limit=3";
    const data = await api("/api/updates" + q);
    if (!data.updates.length) return "";
    return `<div class="card upd-dash" style="margin-top:1rem">
      <div class="upd-dash-head">
        <h3 style="margin:0">Latest updates${target
          ? ` for <span data-no-i18n>${esc(target.name)}</span>` : ""}</h3>
        <a class="btn secondary small" href="#/updates">View all updates</a>
      </div>
      <div class="grid cols3 upd-grid" style="margin-top:.8rem">${
        data.updates.map(u => updateCardHtml(u, true)).join("")}</div>
    </div>`;
  } catch (e) { return ""; }
}

/* ---------------- Super Admin panel (founder only) ----------------
   Two locks: normal login as the founder account + email OTP step-up.
   The admin token lives in sessionStorage (this tab only, gone when
   the tab closes) and expires server-side in 2 hours. The server
   re-checks everything on every call; hiding the menu link here is
   only cosmetics. */
let ADMIN_TOKEN = null;
try { ADMIN_TOKEN = sessionStorage.getItem("pyqverse_admin_token"); }
catch (e) { /* storage unavailable */ }
function setAdminToken(t) {
  ADMIN_TOKEN = t;
  try {
    if (t) sessionStorage.setItem("pyqverse_admin_token", t);
    else sessionStorage.removeItem("pyqverse_admin_token");
  } catch (e) { /* storage unavailable */ }
}
async function adminApi(path, opts) {
  opts = opts || {};
  opts.headers = Object.assign({}, opts.headers || {},
    ADMIN_TOKEN ? { "X-Admin-Token": ADMIN_TOKEN } : {});
  return api(path, opts);
}
function adminStat(num, label) {
  return `<div class="card admin-stat"><div class="stat-num">${fmt(num)}</div>` +
    `<div class="stat-label">${label}</div></div>`;
}
function adminHealthRow(label, valueHtml) {
  return `<div class="admin-health-row"><span>${label}</span><b>${valueHtml}</b></div>`;
}
async function viewAdmin() {
  if (!USER) {
    try { sessionStorage.setItem("pyqverse_admin_return", "1"); }
    catch (e) { /* ignore */ }
    $app.innerHTML = `<div class="empty" style="margin-top:2rem">
      <div class="e-ico">${ICONS.target}</div>
      <h3>Super Admin</h3>
      <p>Log in with the founder account, then verify the OTP sent to that email.</p>
      <a class="btn" href="#/login">Log in</a></div>`;
    return;
  }
  if (!USER.is_super_admin) {
    $app.innerHTML = emptyState("alert", "Admin access only",
      "Your account does not have admin access.", "#/", "Back to home");
    return;
  }
  if (!ADMIN_TOKEN) { viewAdminOtp(); return; }
  $app.innerHTML = `<p class="eyebrow">Founder panel</p><h1>Super Admin</h1>
    <div class="skel"></div><p class="muted">Loading admin panel…</p>`;
  let d;
  try { d = await adminApi("/api/admin/dashboard"); }
  catch (e) {
    if (e.status === 401 || e.status === 403) {
      setAdminToken(null); viewAdminOtp(); return;
    }
    $app.innerHTML = emptyState("alert", "Something went wrong",
      e.message, "#/admin", "Refresh");
    return;
  }
  renderAdminDashboard(d);
}
function viewAdminOtp() {
  $app.innerHTML = `<div class="auth-wrap"><div class="card">
    <p class="eyebrow">Founder panel</p>
    <h1 style="font-size:1.7rem">Super Admin</h1>
    <p class="muted">This panel is only for the founder account.</p>
    <p class="small muted" data-no-i18n>${esc(USER.email)}</p>
    <div id="adMsg" style="margin:.6rem 0"></div>
    <button class="btn big" id="adSend" style="width:100%;justify-content:center">Send OTP to my email</button>
    <div id="adOtpBox" hidden>
      <label class="flabel" for="adOtp">Enter the 6-digit OTP</label>
      <input type="text" id="adOtp" class="otp-input" inputmode="numeric"
        autocomplete="one-time-code" maxlength="6" placeholder="••••••">
      <button class="btn big" id="adVerify" style="width:100%;justify-content:center;margin-top:.8rem">Verify and open panel</button>
      <p class="small muted" style="text-align:center;margin-top:.7rem">
        <button type="button" class="link-btn" id="adResend">Resend OTP</button></p>
    </div>
    <p class="small muted" style="margin-top:1rem">The OTP is valid for 10 minutes. The panel stays unlocked for 2 hours on this tab.</p>
  </div></div>`;
  const msg = document.getElementById("adMsg");
  const send = async () => {
    const btn = document.getElementById("adSend");
    btn.disabled = true;
    try {
      const r = await api("/api/admin/request-otp",
        { method: "POST", body: "{}" });
      document.getElementById("adOtpBox").hidden = false;
      msg.innerHTML = `<div class="feedback ok">${esc(r.detail || "")}` +
        (r.dev_otp ? ` <span data-no-i18n>(${esc(r.dev_otp)})</span>` : "") +
        `</div>`;
      document.getElementById("adOtp").focus();
    } catch (e) {
      msg.innerHTML = `<div class="feedback no">${esc(e.message)}</div>`;
    }
    btn.disabled = false;
  };
  document.getElementById("adSend").onclick = send;
  document.getElementById("adResend").onclick = send;
  const verify = async () => {
    const otp = document.getElementById("adOtp").value.trim();
    if (!/^\d{6}$/.test(otp)) {
      msg.innerHTML = `<div class="feedback no">${esc(trText("Enter the 6-digit OTP"))}</div>`;
      return;
    }
    const btn = document.getElementById("adVerify");
    btn.disabled = true;
    try {
      const r = await api("/api/admin/verify-otp",
        { method: "POST", body: JSON.stringify({ otp }) });
      setAdminToken(r.admin_token);
      viewAdmin();
    } catch (e) {
      msg.innerHTML = `<div class="feedback no">${esc(e.message)}</div>`;
      btn.disabled = false;
    }
  };
  document.getElementById("adVerify").onclick = verify;
  document.getElementById("adOtp").addEventListener("keydown",
    e => { if (e.key === "Enter") verify(); });
}
async function adminUpdatesInit(d) {
  const listEl = document.getElementById("adUpdList");
  const examSel = document.getElementById("adUpdExam");
  if (!listEl || !examSel) return;
  let data;
  try { data = await adminApi("/api/admin/updates"); }
  catch (e) {
    listEl.innerHTML = `<p class="muted small">${esc(e.message)}</p>`;
    return;
  }
  examSel.innerHTML = (data.families || []).map(f =>
    `<option value="${esc(f.code)}">${esc(f.name)}</option>`).join("") +
    (d.bank.exams_detail || []).map(e =>
      `<option value="${esc(e.code)}">${esc(e.code)} — ${esc(e.name)}</option>`
    ).join("");
  const paint = (updates) => {
    listEl.innerHTML = updates.length ? updates.map(u => `
      <div class="admin-upd-row${u.status === "expired" ? " is-expired" : ""}">
        <div class="admin-upd-main">
          <span class="tag exam" data-no-i18n>${esc(u.exam_code)}</span>
          <span class="tag">${esc(UPDATE_CAT_LABEL[u.category] || u.category)}</span>
          ${updateStatusBadge(u)}
          <b data-no-i18n>${esc(u.title)}</b>
          <span class="small muted" data-no-i18n>${
            [u.last_date ? "last " + u.last_date : "",
             u.event_date ? "event " + u.event_date : "",
             u.posted_date ? "posted " + u.posted_date : ""]
              .filter(Boolean).join(" · ")}</span>
        </div>
        <button type="button" class="btn secondary small"
          data-upd-del="${u.id}">Delete</button>
      </div>`).join("")
      : `<p class="muted small">No updates yet. Add the first verified notice above.</p>`;
    listEl.querySelectorAll("[data-upd-del]").forEach(btn => {
      btn.onclick = async () => {
        if (!confirm(trText("Delete this update?"))) return;
        try {
          await adminApi("/api/admin/updates/" + btn.dataset.updDel,
            { method: "DELETE" });
          toast("Update deleted.");
          adminUpdatesInit(d);
        } catch (e) { toast(e.message); }
      };
    });
  };
  paint(data.updates || []);
  const addBtn = document.getElementById("adUpdAdd");
  addBtn.onclick = async () => {
    const val = (id) => document.getElementById(id).value.trim();
    const payload = {
      exam_code: examSel.value,
      category: document.getElementById("adUpdCat").value,
      title: val("adUpdTitle"), summary: val("adUpdSummary"),
      source_name: val("adUpdSourceName"),
      source_url: val("adUpdSourceUrl"),
      posted_date: val("adUpdPosted") || null,
      last_date: val("adUpdLast") || null,
      event_date: val("adUpdEvent") || null,
    };
    addBtn.disabled = true;
    try {
      await adminApi("/api/admin/updates",
        { method: "POST", body: JSON.stringify(payload) });
      toast("Update added.");
      ["adUpdTitle", "adUpdSummary", "adUpdSourceName",
       "adUpdSourceUrl", "adUpdPosted", "adUpdLast", "adUpdEvent"]
        .forEach(id => { document.getElementById(id).value = ""; });
      adminUpdatesInit(d);
    } catch (e) { toast(e.message); }
    addBtn.disabled = false;
  };
}
function renderAdminDashboard(d) {
  const u = d.users, b = d.bank, a = d.activity, h = d.health;
  const providers = Object.entries(h.email_providers)
    .filter(([, on]) => on).map(([k]) => k).join(", ") || "—";
  const upH = Math.floor(h.uptime_seconds / 3600);
  const upM = Math.floor((h.uptime_seconds % 3600) / 60);
  const yearRows = Object.entries(b.year_counts)
    .sort((x, y) => y[0] - x[0]);
  const maxYear = Math.max(1, ...yearRows.map(([, n]) => n));
  const signupRows = u.signups_last_7_days;
  const maxSignup = Math.max(1, ...signupRows.map(r => r.count));
  $app.innerHTML = `
  <p class="eyebrow">Founder panel</p>
  <div class="admin-head"><h1>Super Admin</h1>
    <div class="admin-head-btns">
      <button class="btn secondary small" id="adRefresh">Refresh</button>
      <button class="btn secondary small" id="adLock">Lock panel</button>
    </div></div>
  <p class="muted small" data-no-i18n>${esc(d.admin_email)} · ${esc(h.server_time_ist)}</p>

  <div class="grid cols4 admin-stats">
    ${adminStat(u.total, "Total users")}
    ${adminStat(u.signups_today, "Signups today")}
    ${adminStat(b.total_questions, "Total questions")}
    ${adminStat(b.exams_with_questions, "Exams with questions")}
    ${adminStat(a.attempts_today, "Attempts today")}
    ${adminStat(a.active_users_today, "Active users today")}
    ${adminStat(u.verified, "Verified users")}
    ${adminStat(a.pending_payment_orders, "Pending payment orders")}
  </div>

  <div class="grid cols2" style="margin-top:1rem">
    <div class="card"><h3 class="admin-h">System health</h3>
      ${adminHealthRow("Database",
        `<span data-no-i18n>${esc(h.db)} · ${esc(h.db_engine)}</span>`)}
      ${adminHealthRow("Email service",
        h.email_configured ? "Configured" : "Not configured")}
      ${adminHealthRow("Email providers",
        `<span data-no-i18n>${esc(providers)}</span>`)}
      ${adminHealthRow("Payments", h.payments_enabled ? "On" : "Off")}
      ${adminHealthRow("Google login",
        h.google_login_enabled ? "On" : "Off")}
      ${adminHealthRow("Mode", h.production ? "Production" : "Development")}
      ${adminHealthRow("Uptime",
        `<span data-no-i18n>${upH}h ${upM}m</span>`)}
      ${adminHealthRow("Total attempts", fmt(a.attempts_total))}
      ${adminHealthRow("Tests taken", fmt(a.tests_total))}
    </div>
    <div class="card"><h3 class="admin-h">Signups in the last 7 days</h3>
      ${signupRows.map(r => `<div class="admin-bar-row">
        <span class="admin-bar-label" data-no-i18n>${esc(r.date.slice(5))}</span>
        <span class="admin-bar"><i style="width:${Math.round(r.count / maxSignup * 100)}%"></i></span>
        <b>${fmt(r.count)}</b></div>`).join("")}
      <h3 class="admin-h" style="margin-top:1.1rem">Year coverage</h3>
      <p class="small muted" data-no-i18n>${b.year_min || "—"} – ${b.year_max || "—"} · ${fmt(b.with_hindi)} Hindi · ${fmt(b.with_solution)} solutions</p>
      <div class="admin-years">${yearRows.map(([y, n]) =>
        `<span class="tag" data-no-i18n title="${fmt(n)}">${y} · ${fmt(n)}</span>`).join("")}</div>
    </div>
  </div>


  <div class="card" style="margin-top:1rem">
    <h3 class="admin-h">Exam updates</h3>
    <div class="toolbar">
      <div><label class="flabel" for="adUpdExam">Exam / stream</label>
        <select id="adUpdExam"></select></div>
      <div><label class="flabel" for="adUpdCat">Category</label>
        <select id="adUpdCat">
          <option value="job">Job / Vacancy</option>
          <option value="exam_date">Exam date</option>
          <option value="admit_card">Admit card</option>
          <option value="result">Result</option>
          <option value="notification">Notification</option>
        </select></div>
    </div>
    <div class="toolbar" style="margin-top:.6rem">
      <div style="flex:2"><label class="flabel" for="adUpdTitle">Title</label>
        <input type="text" id="adUpdTitle" maxlength="220"></div>
      <div style="flex:2"><label class="flabel" for="adUpdSummary">Summary</label>
        <input type="text" id="adUpdSummary" maxlength="600"></div>
    </div>
    <div class="toolbar" style="margin-top:.6rem">
      <div><label class="flabel" for="adUpdSourceName">Source name</label>
        <input type="text" id="adUpdSourceName" maxlength="120"></div>
      <div style="flex:2"><label class="flabel" for="adUpdSourceUrl">Source URL (official https)</label>
        <input type="url" id="adUpdSourceUrl" maxlength="500"
          placeholder="https://…"></div>
    </div>
    <div class="toolbar" style="margin-top:.6rem">
      <div><label class="flabel" for="adUpdPosted">Posted date</label>
        <input type="date" id="adUpdPosted"></div>
      <div><label class="flabel" for="adUpdLast">Last date</label>
        <input type="date" id="adUpdLast"></div>
      <div><label class="flabel" for="adUpdEvent">Event date</label>
        <input type="date" id="adUpdEvent"></div>
      <div class="shrink"><button type="button" class="btn"
        id="adUpdAdd">Add update</button></div>
    </div>
    <div id="adUpdList" style="margin-top:1rem"></div>
  </div>
  <div class="card" style="margin-top:1rem">
    <h3 class="admin-h">Recent users</h3>
    <input type="search" id="adUserSearch" class="admin-search"
      placeholder="Search users by name or email" aria-label="Search users by name or email">
    <div class="admin-table-wrap"><table class="lb-table admin-table">
      <thead><tr><th>Name</th><th>Email</th><th>Plan</th>
      <th>Attempts</th><th>Joined</th></tr></thead>
      <tbody id="adUserRows"></tbody></table></div>
    <p class="muted small" id="adUserEmpty" hidden>No users match your search.</p>
  </div>

  <div class="card" style="margin-top:1rem">
    <h3 class="admin-h">Question bank by exam</h3>
    <input type="search" id="adExamSearch" class="admin-search"
      placeholder="Search exams" aria-label="Search exams">
    <div class="admin-table-wrap"><table class="lb-table admin-table">
      <thead><tr><th>Exam</th><th>Questions</th><th>Hindi</th>
      <th>Solutions</th><th>Years</th><th>Subjects</th><th>Topics</th></tr></thead>
      <tbody id="adExamRows"></tbody></table></div>
    <p class="muted small" id="adExamEmpty" hidden>No exam matches your search.</p>
  </div>`;

  const userRows = (users) => users.map(x => `<tr>
    <td data-no-i18n>${esc(x.name || "—")}</td>
    <td data-no-i18n>${esc(x.email)}<br><span class="small muted">${x.email_verified ? "Verified" : "Not verified"}</span></td>
    <td data-no-i18n>${esc(x.plan)}</td>
    <td>${fmt(x.attempts)}</td>
    <td data-no-i18n>${esc((x.created_at || "").slice(0, 10))}</td></tr>`).join("");
  const paintUsers = (users) => {
    document.getElementById("adUserRows").innerHTML = userRows(users);
    document.getElementById("adUserEmpty").hidden = users.length > 0;
  };
  paintUsers(d.recent_users);
  let userTimer = null;
  document.getElementById("adUserSearch").addEventListener("input", (e) => {
    clearTimeout(userTimer);
    const q = e.target.value.trim();
    userTimer = setTimeout(async () => {
      try {
        const r = await adminApi("/api/admin/dashboard?q=" +
          encodeURIComponent(q));
        paintUsers(r.recent_users);
      } catch (err) { /* keep current rows on a failed search */ }
    }, 300);
  });

  const examRows = (exams) => exams.map((e, i) => {
    const yrs = Object.entries(e.years || {})
      .sort((x, y) => y[0] - x[0]);
    return `<tr class="admin-exam-row" data-exam="${i}" tabindex="0"
      aria-expanded="false">
      <td><b data-no-i18n>${esc(e.code)}</b><br>
        <span class="small muted" data-no-i18n>${esc(e.name)}</span></td>
      <td><b>${fmt(e.questions)}</b></td>
      <td>${fmt(e.with_hindi)}</td><td>${fmt(e.with_solution)}</td>
      <td data-no-i18n>${e.year_min ? e.year_min + "–" + e.year_max : "—"}</td>
      <td>${fmt(e.subjects)}</td><td>${fmt(e.topics)}</td></tr>
    <tr class="admin-exam-years" hidden><td colspan="7">
      <div class="admin-years">${yrs.length
        ? yrs.map(([y, n]) =>
          `<span class="tag" data-no-i18n>${y} · ${fmt(n)}</span>`).join("")
        : "—"}</div></td></tr>`;
  }).join("");
  const paintExams = (exams) => {
    document.getElementById("adExamRows").innerHTML = examRows(exams);
    document.getElementById("adExamEmpty").hidden = exams.length > 0;
    document.querySelectorAll(".admin-exam-row").forEach(row => {
      const toggle = () => {
        const detail = row.nextElementSibling;
        detail.hidden = !detail.hidden;
        row.setAttribute("aria-expanded", String(!detail.hidden));
      };
      row.onclick = toggle;
      row.onkeydown = (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault(); toggle();
        }
      };
    });
  };
  paintExams(b.exams_detail);
  document.getElementById("adExamSearch").addEventListener("input", (e) => {
    const q = e.target.value.trim().toLowerCase();
    paintExams(b.exams_detail.filter(x => !q ||
      (x.code + " " + x.name + " " + x.category).toLowerCase()
        .includes(q)));
  });

  adminUpdatesInit(d);
  document.getElementById("adRefresh").onclick = () => viewAdmin();
  document.getElementById("adLock").onclick = () => {
    setAdminToken(null); viewAdminOtp();
  };
}

/* ---------------- Router ---------------- */
const ROUTES = {
  "/": viewHome, "/revision": viewRevision, "/library": viewLibrary,
  "/mock": viewMock, "/custom": viewCustom, "/chapters": viewChapters,
  "/daily": viewDaily, "/updates": viewUpdates,
  "/flashcards": viewFlashcards, "/notes": viewNotes,
  "/papers": viewPapers, "/planner": viewPlanner,
  "/notebooks": viewNotebooks, "/bookmarks": viewNotebooks,
  "/mistakes": viewMistakes, "/leaderboard": viewLeaderboard,
  "/stats": viewStats, "/profile": viewProfile,
  "/login": () => viewAuth("login"), "/register": () => viewAuth("register"),
  "/forgot": viewForgot, "/admin": viewAdmin, "/choose-exam": viewChooseExam,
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
