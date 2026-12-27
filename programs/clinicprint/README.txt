ClinicPrint - print files that arrive by email
=================================================
1. Install Python 3 (python.org, tick "Add python.exe to PATH") and SumatraPDF.
2. Copy config.example.json to config.json and fill in:
   - printer name (run:  py printbot.py --list-printers)
   - the Gmail address and its App Password (not the normal password)
   - allowed_senders: the addresses allowed to print
3. Check everything:   py printbot.py --check
4. Run:                pythonw printbot.py
