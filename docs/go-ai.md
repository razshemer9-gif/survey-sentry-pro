# GO — מילוי דוחות בדיבור חופשי (AI)

## איך זה עובד

1. העובד לוחץ **GO** בעורך הדוח. הכפתור נהיה אדום ומהבהב, ומסך העריכה נשאר פתוח.
2. GO **מקריא בקול** את הכותרת הבאה שעוד ריקה בדוח, במילים של ה-voice script
   (למשל "מי המזמין?"), ומקשיב לתשובה עד הפסקה בדיבור.
3. התשובה נשמרת בטלפון, מתומללת (Groq, `whisper-large-v3`) ומובנת (`openai/gpt-oss-120b`)
   יחד עם השאלה שנשאלה. אפשר לענות בחופשיות, גם על דברים שלא נשאלו, והכול נכתב בדוח.
4. בממצאים GO מבקש "תאר ממצא", ואחר כך שואל מה שחסר בו (המלצה, קדימות, תקין/לא תקין),
   עד שאומרים "סיימתי".
5. כמה דברים מטופלים בטלפון בלי AI: "דלג", "שוב", "רגע", "סיום", "סיימתי", כן/לא,
   קדימות ותקין/לא תקין.
6. כשחסר מידע מהותי, המודל שואל שאלת הבהרה, ו-GO מקריא אותה.
7. בפס התחתון מופיעים השאלה הנוכחית, כפתור **דלג**, מה נכתב אחרון עם **בטל**, וכפתור עצירה.
8. בזמן ש-GO מדבר המיקרופון סגור. באייפון, כשהמיקרופון פתוח הצליל עובר לרמקול השיחות
   ונשמע חלש מאוד.
9. אם החיבור נופל, GO אומר את זה וממשיך להקשיב בלי שאלות. מה שנאמר נשמר בטלפון
   ונכנס לדוח כשהחיבור חוזר.
10. כשאין הקלטה או דיבור בדפדפן, או ש-GO לא מוגדר בשרת, לחיצה על GO מפעילה את
    המילוי המודרך הישן.

## הגדרה (פעם אחת)

1. ליצור מפתח ב-https://console.groq.com/keys.
2. ב-Supabase: **Edge Functions → Secrets** (Project Settings → Edge Functions),
   להוסיף `GROQ_API_KEY` עם המפתח. המפתח לא נכנס לקוד ולא ל-GitHub.
3. מומלץ: ב-Groq, **Settings → Data Controls** להפעיל Zero Data Retention.

## הגדרות אופציונליות (Secrets)

| שם | ברירת מחדל | משמעות |
|---|---|---|
| `GO_ENABLED` | `true` | `false` מכבה את GO בלי deploy |
| `GO_USER_DAILY_EXTRACTS` | `150` | עיבודים לעובד ב-24 שעות |
| `GO_USER_DAILY_AUDIO_SECONDS` | `3600` | שניות הקלטה לעובד ב-24 שעות |
| `GO_AI_BASE_URL` | `https://api.groq.com/openai/v1` | ספק תואם OpenAI אחר |
| `GO_STT_MODEL` | `whisper-large-v3` | מודל תמלול |
| `GO_LLM_MODEL` | `openai/gpt-oss-120b` | מודל הבנה |
| `GO_AI_API_KEY` | — | מפתח לספק אחר (במקום `GROQ_API_KEY`) |

## מעקב

- טבלה `public.go_usage`: שורה לכל קריאה (ספירות בלבד, בלי תמלולים או תוכן).
- `go_usage_summary(hours)`: לבעלים/מנהלים בלבד. מוצג בהגדרות → "GO · שימוש ב-AI".

## חזרה לאחור (Rollback)

- כיבוי מיידי: `GO_ENABLED=false` ב-Secrets. "מילוי מודרך" ממשיך לעבוד.
- קוד: revert ל-PR. ה-GO הקודם חוזר כמו שהיה.
- מסד נתונים: `DROP FUNCTION public.go_usage_summary(integer); DROP TABLE public.go_usage;`
- טיוטות בטלפון נמצאות במסד נפרד (`survey-sentry-go`) ולא נוגעות בדוחות.

## קבצים

- `supabase/functions/go-assistant/` (שרת: `index.ts`, `provider.ts`, `logic.ts`)
- `src/lib/go/` (הקשר, החלה, טיוטות, צינור עיבוד, הקלטה, API)
- `src/lib/go/live.ts` (הקשבה וחיתוך לפי הפסקות), `src/lib/go/guide.ts` (מה לשאול), `src/hooks/use-go.ts`, `src/components/GoAssistant.tsx`, `src/components/settings/GoUsage.tsx`
