# GO — מילוי דוחות בדיבור חופשי (AI)

## איך זה עובד

1. העובד לוחץ **GO** בעורך הדוח, מקליט ומדבר חופשי (עד 3 דקות להקלטה).
2. ההקלטה נשמרת בטלפון (IndexedDB) תוך כדי הקלטה, כל 3 שניות.
3. Edge Function בשם `go-assistant` מתמלל אותה (Groq, `whisper-large-v3`, עברית),
   ואז `openai/gpt-oss-120b` מחלץ ממנה ממצאים ושדות דוח לפי סוג הדוח הפעיל
   (structured output במצב strict, עם fallback ל-JSON mode).
4. הצעות חוזרות לטלפון. העובד בודק, עורך, מאשר, ורק אז הן נכתבות בדוח
   דרך `editReport` של העורך, ונשמרות כמו כל עריכה אחרת.
5. "מילוי מודרך" (ה-GO הקודם, שאלה-תשובה) נשאר זמין מתוך אותו מסך.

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
- `src/hooks/use-go.ts`, `src/components/GoAssistant.tsx`, `src/components/settings/GoUsage.tsx`
