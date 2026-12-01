# GO — מילוי דוחות בדיבור חופשי (AI)

## איך זה עובד

1. העובד לוחץ **GO** בעורך הדוח. הכפתור הופך לאדום ומהבהב, ומסך העריכה נשאר פתוח.
2. מדברים חופשי. בכל הפסקה קצרה (כ-1.3 שניות) הקטע שנאמר נחתך, נשמר בטלפון
   (IndexedDB) ונשלח. קטעי שקט ארוכים נזרקים ולא נשלחים.
3. Edge Function בשם `go-assistant` מתמללת כל קטע (Groq, `whisper-large-v3`, עברית),
   ו-`openai/gpt-oss-120b` מחלץ ממנו ממצאים ושדות לפי סוג הדוח
   (structured output במצב strict). המודל מקבל גם את מה שנאמר קודם באותה הקלטה,
   כדי שהמשך משפט יעדכן את אותו ממצא.
4. התוצאה נכתבת ישר לדוח דרך `editReport` של העורך. הממצא נגלל למסך ומסומן לרגע,
   ופס תחתון מציג מה נכתב עם כפתור **בטל**. שאלות הבהרה מוצגות באותו פס,
   ועונים עליהן פשוט ממשיכים לדבר.
5. לחיצה נוספת על GO עוצרת את ההקלטה.
6. כשאין הקלטה בדפדפן או ש-GO לא מוגדר בשרת, לחיצה על GO מפעילה את המילוי המודרך
   (שאלה-תשובה).
7. בלי חיבור לאינטרנט הקטעים נשמרים בטלפון ונשלחים לבד כשהחיבור חוזר,
   כולל אחרי סגירה ופתיחה של האפליקציה.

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
- `src/lib/go/live.ts` (חיתוך לפי הפסקות דיבור), `src/hooks/use-go.ts`, `src/components/GoAssistant.tsx`, `src/components/settings/GoUsage.tsx`
