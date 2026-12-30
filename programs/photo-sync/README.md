# Photo Sync 2.0
שולחת תמונות וסרטונים מהטלפון לתיקייה במחשב Windows, ברשת המקומית. קובץ EXE אחד, בלי Python ובלי חלון פתוח. עולה לבד בכניסה ל-Windows.

- בנייה: `./build.sh` (צריך Go ו-mingw-w64). התוצר: `downloads/PhotoSync.exe`.
- בדיקות: `go test .`
- הגדרות ויומן במחשב: `%LOCALAPPDATA%\PhotoSync`.
- `server.py` ו-`start-mac.command` הם גרסת ה-Python הישנה, ונשארו בשביל Mac.
- `third_party/` מכיל עותקים של rsc.io/qr ושל golang.org/x/sys/windows, עם הרישיונות שלהם.
