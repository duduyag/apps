# התוכנות של דודו

אתר: **https://duduyag.github.io/apps/**

אתר שאפשר להתקין בטלפון כאפליקציה, עם רשימת כל התוכנות להורדה והתקנה, בלי התחברות ל-GitHub ובלי טוקנים.
מכל תוכנה אפשר לשלוח קישור בוואטסאפ או בהודעה, וגם לשלוח את העמוד כולו.

## איפה הקבצים
כל קבצי ההתקנה נמצאים בתיקייה `downloads/`, והאתר מגיש אותם ישירות. קישור ישיר לקובץ נראה כך:

```
https://duduyag.github.io/apps/downloads/<file>
```

## הוספת תוכנה חדשה
1. מעלים את קובץ ההתקנה לתיקייה `downloads/` (עד 100MB לקובץ).
2. מוסיפים רשומה לקובץ `apps.js`.

## עדכון DICOM Bone Report
גרסת הטלפון והדפדפן יושבת בתיקייה `bone-report/`. מעדכנים את שתי הגרסאות יחד מתוך המאגר dicom-bone-report:
`python3 build.py && python3 tools/publish_to_apps.py <תיקיית המאגר הזה>`

## קוד המקור
| תוכנה | קוד מקור |
|---|---|
| PC Cleaner | duduyag/pc-cleaner (פרטי) |
| ClinicVault | duduyag/clinicvault (פרטי) |
| DICOM Bone Report | duduyag/dicom-bone-report (פרטי) |
| TV Banners | duduyag/tv-banners |
| Photo Sync, Scheduled Restart, ClinicPrint, Implant Portal, Patient Call | התיקייה `programs/` במאגר הזה |
