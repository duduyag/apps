// רשימת התוכנות. כדי להוסיף תוכנה: מעלים את הקובץ לתיקייה downloads ומוסיפים אובייקט לרשימה.
const REL = "downloads/";

const CATEGORIES = [
  { id: "windows", title: "תוכנות למחשב Windows" },
  { id: "tv", title: "טלוויזיה וממיר" },
  { id: "phone", title: "אפליקציות לטלפון" },
  { id: "learn", title: "אתרי לימוד וקורסים" },
  { id: "sites", title: "דפי נחיתה ואתרים" },
  { id: "dev", title: "בפיתוח (קוד מקור)" },
];

const APPS = [
  {
    id: "pc-cleaner", cat: "windows", icon: "🧹", name: "PC Cleaner",
    desc: "ניקוי קבצים מיותרים, תוכנות הפעלה, רישום, תיקונים ודרייברים. ל-Windows 10/11.",
    version: "1.1",
    files: [
      { label: "הורדת התקנה (EXE)", url: REL + "PcCleaner-Setup.exe", size: "64MB" },
    ],
    steps: [
      "מורידים את PcCleaner-Setup.exe ופותחים אותו.",
      "אם Windows מציג \"Windows protected your PC\": לוחצים More info ואז Run anyway.",
      "עוברים על אשף ההתקנה. בסוף יופיע אייקון בשולחן העבודה.",
    ],
  },
  {
    id: "clinicvault", cat: "windows", icon: "🛡️", name: "ClinicVault",
    desc: "גיבוי מוצפן של נתוני המרפאה ל-Google Drive, עם תזמון, גרסאות והגנה מכופר.",
    version: "0.1.0",
    files: [{ label: "הורדה (ZIP)", url: REL + "ClinicVault-0.1.0-windows.zip", size: "3.5MB" }],
    steps: [
      "מורידים ופורסים את ה-ZIP (קליק ימני, Extract All).",
      "לוחצים פעמיים על Install ClinicVault.cmd ומאשרים הרשאות מנהל.",
      "החלון של ClinicVault נפתח בדפדפן, ושם מגדירים את הגיבוי.",
    ],
    note: "גרסה ראשונה. חלקי Windows עוד לא נבדקו על מחשב אמיתי.",
  },
  {
    id: "dicom-bone-report", cat: "windows", icon: "🦴", name: "DICOM Bone Report",
    desc: "פתיחת סריקות CBCT, מדידת גובה עצם במ\"מ ותכנון שתלים, גם על דוחות PDF ותמונות ממכוני צילום שונים. עובד בלי אינטרנט.",
    version: "1.5.0",
    files: [{ label: "הורדה (ZIP)", url: REL + "DICOMBoneReport.zip", size: "626KB" }],
    open: "https://duduyag.github.io/apps/bone-report/",
    steps: [
      "מורידים ופורסים את ה-ZIP.",
      "לוחצים פעמיים על Install.cmd. נוצר אייקון בשולחן העבודה. אם הייתה גרסה קודמת, היא מתעדכנת.",
      "פותחים את התוכנה ובוחרים תיקיית DICOM, או דוח PDF / תמונה.",
      "בלי התקנה: הכפתור \"פתיחה\" מפעיל את אותה תוכנה בדפדפן.",
    ],
    note: "כלי עזר לתכנון. המדידות הן הערכה וצריך לאמת אותן.",
  },
  {
    id: "scheduled-restart", cat: "windows", icon: "⏰", name: "Scheduled Restart",
    desc: "הפעלה מחדש או כיבוי אוטומטי של המחשב בימים ובשעה שבוחרים. חלון פשוט, בלי התקנה.",
    version: "1.0",
    files: [{ label: "הורדה (ZIP)", url: REL + "ScheduledRestart.zip", size: "16KB" }],
    steps: [
      "מורידים ופורסים את ה-ZIP.",
      "לוחצים פעמיים על ScheduledRestart.bat ומאשרים הרשאות מנהל.",
      "בוחרים פעולה, שעה וימים, ולוחצים Save and activate.",
    ],
  },
  {
    id: "photo-sync", cat: "windows", icon: "📲", name: "Photo Sync",
    desc: "שולחים תמונות וסרטונים מהטלפון ישר לתיקייה במחשב או ב-NAS, ברשת ה-Wi-Fi. רצה ברקע בלי חלון ועולה לבד עם Windows.",
    version: "2.0",
    files: [{ label: "הורדת התקנה (EXE)", url: REL + "PhotoSync.exe", size: "10MB" }],
    steps: [
      "אם יש במחשב גרסה ישנה: סוגרים את החלון השחור. אם היא רצה ברקע, מפעילים בתיקייה שלה את 3-stop-and-uninstall.bat.",
      "מורידים את PhotoSync.exe ולוחצים עליו פעמיים. לא צריך Python.",
      "אם Windows מציג \"Windows protected your PC\": לוחצים More info ואז Run anyway.",
      "אם חומת האש של Windows שואלת, לוחצים Allow (אפשר גישה).",
      "נפתח דף עם קוד QR. סורקים אותו בטלפון ומוסיפים למסך הבית.",
      "זהו. מכאן התוכנה עולה לבד בכל כניסה ל-Windows. להגדרות: האייקון Photo Sync בשולחן העבודה.",
    ],
    note: "כדי לשמור על האייקון הקיים בטלפון: שמים את PhotoSync.exe בתיקייה של הגרסה הישנה ומפעילים אותו משם.",
  },
  {
    id: "clinicprint", cat: "windows", icon: "🖨️", name: "ClinicPrint",
    desc: "מדפיס קבצים שמגיעים במייל (PDF, תמונות, Word) ושולח אישור חזרה.",
    version: "22/12",
    files: [{ label: "הורדה (ZIP)", url: REL + "ClinicPrint.zip", size: "14KB" }],
    steps: [
      "מתקינים Python ו-SumatraPDF.",
      "פורסים את ה-ZIP, מעתיקים את config.example.json ל-config.json וממלאים מדפסת, מייל ושולחים מורשים.",
      "בודקים:  py printbot.py --check",
      "מפעילים:  pythonw printbot.py",
    ],
    note: "רק הקובץ הראשי נמצא. אם היו קבצי התקנה נוספים, הם לא נשמרו.",
  },
  {
    id: "tv-banners-manager", cat: "tv", icon: "🖥️", name: "TV Banners Manager",
    desc: "תוכנת Windows לניהול הבאנרים בטלוויזיה: מוצאת את הממיר, מתקינה עליו את האפליקציה, עורכת ומפרסמת באנרים. בכל מחשב רשימה פרטית משלו, שמתחילה ריקה.",
    version: "1.1.7",
    files: [
      { label: "הורדה (ZIP)", url: REL + "TVBannersManager.zip", size: "71KB" },
    ],
    steps: [
      "מורידים ופורסים את ה-ZIP.",
      "לוחצים פעמיים על TVBannersManager.exe ועונים \"כן\" להתקנה.",
      "התוכנה מתעדכנת לבד בכל פתיחה.",
    ],
  },
  {
    id: "bone-report-phone", cat: "phone", icon: "🦴", name: "Bone Report לטלפון",
    desc: "תכנון שתלים על דוח CT (PDF או תמונה) מהטלפון: הנחת שתלים, הטיה, סרגל ושיתוף בוואטסאפ. הקבצים נשארים במכשיר.",
    version: "1.5.0",
    open: "https://duduyag.github.io/apps/bone-report/",
    steps: [
      "אייפון: פותחים ב-Safari, ואז שיתוף ⬆️ ← \"הוסף למסך הבית\".",
      "אנדרואיד: פותחים ב-Chrome, ואז תפריט ⋮ ← \"הוספה למסך הבית\".",
      "לוחצים Open report PDF / image ובוחרים דוח. אחרי הפתיחה הראשונה זה עובד גם בלי אינטרנט.",
      "לפני שסוגרים: מייצאים PDF או JPG. השתלים לא נשמרים באפליקציה.",
    ],
    note: "כלי עזר לתכנון. המדידות הן הערכה וצריך לאמת אותן. סריקת DICOM מלאה פותחים במחשב.",
  },
  {
    id: "ast-yehud-upload", cat: "phone", icon: "🩻", name: "AST Yehud Upload",
    desc: "צילום והעלאה של צילומי רנטגן וטפסי הסכמה ל-Google Drive של מרפאת AST יהוד.",
    open: "https://duduyag.github.io/ast-yehud-upload/",
    steps: [
      "פותחים את הקישור באייפון ב-Safari.",
      "שיתוף ⬆️ ← \"הוסף למסך הבית\".",
      "בפעם הראשונה צריך את קישור ההגדרה הפרטי (לא נמצא כאן, מטעמי אבטחה).",
    ],
  },
  {
    id: "dt-aesthetic-upload", cat: "phone", icon: "✨", name: "DT Aesthetic Upload",
    desc: "צילום והעלאה של תמונות ווידאו של מטופלים לתיקיית DTAesthetic ב-Drive.",
    open: "https://duduyag.github.io/dt-aesthetic-upload/",
    steps: [
      "פותחים את הקישור באייפון ב-Safari.",
      "שיתוף ⬆️ ← \"הוסף למסך הבית\".",
      "בפעם הראשונה צריך את קישור ההגדרה הפרטי (לא נמצא כאן, מטעמי אבטחה).",
    ],
  },
  { id: "kidsai", cat: "learn", icon: "🤖", name: "AI בכיף", desc: "צעדים ראשונים ובטוחים ב-AI לילדים, בעברית.", open: "https://duduyag.github.io/kidsai/" },
  { id: "kidsai-part2", cat: "learn", icon: "🧠", name: "AI בכיף חלק 2", desc: "תרגילי AI מתקדמים לילדים.", open: "https://duduyag.github.io/kidsai-part2/" },
  { id: "ailearning", cat: "learn", icon: "🎓", name: "AI Learning", desc: "אתר לילדים ללימוד יסודות ה-AI.", open: "https://a-ilearning-client.vercel.app" },
  { id: "dpo-course", cat: "learn", icon: "🔐", name: "קורס DPO", desc: "קורס ממונה הגנת פרטיות, עם מבחן ומילון מונחים.", open: "https://duduyag.github.io/dpo-course/" },
  { id: "snoring-course", cat: "learn", icon: "😴", name: "קורס סד נחירות", desc: "חומרי לימוד למשתתפי הקורס.", open: "https://duduyag.github.io/snoring-course/" },
  { id: "drdudu", cat: "sites", icon: "🦷", name: "ד\"ר דודו – דף נחיתה", desc: "דף נחיתה של המרפאה.", open: "https://duduyag.github.io/DUDUJAG/" },
  { id: "giljag", cat: "sites", icon: "🌙", name: "ד\"ר גיל – נחירות", desc: "דף נחיתה לטיפול בנחירות.", open: "https://duduyag.github.io/giljag/" },
  { id: "airos", cat: "sites", icon: "💤", name: "AIROS", desc: "דף נחיתה לטיפול בנחירות.", open: "https://duduyag.github.io/airos/" },
  { id: "icd-antisnore", cat: "sites", icon: "🛌", name: "ICD Anti-snore", desc: "דף נחיתה של ICD לסד נחירות.", open: "https://duduyag.github.io/ICD-antisnore/" },
  { id: "icd-leads", cat: "sites", icon: "📋", name: "ICD Leads", desc: "דף איסוף לידים של ICD ישראל.", open: "https://duduyag.github.io/icd-leads/" },
  { id: "icdpromo", cat: "sites", icon: "📣", name: "ICD Promo", desc: "דף קידום ICD, קטלוג ופלייר כנס.", open: "https://duduyag.github.io/ICDPROMO/" },
  { id: "dududigital", cat: "sites", icon: "💡", name: "Dudu Digital", desc: "אתר שירותי הדיגיטל.", open: "https://duduyag.github.io/dududigital/" },
  {
    id: "implant-portal", cat: "dev", icon: "🗂️", name: "פורטל תכנון שתלים",
    desc: "קוד המקור של הפורטל למרפאות שולחות תיקים. עוד לא באוויר, צריך פרויקט Firebase.",
    files: [{ label: "קוד מקור (ZIP)", url: REL + "implant-portal.zip", size: "240KB" }],
    steps: ["ההוראות המלאות בקובץ SETUP.md שבתוך ה-ZIP."],
  },
];
