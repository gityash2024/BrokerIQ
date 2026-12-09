import type { NoticeMilestone } from './billing-notice-policy';

type Copy = { upcoming: string; expired: string; upcomingBody: string; expiredBody: string; cta: string };

/** Shared notice keys per supported language; actual plan names remain original. */
const copy: Record<string, Copy> = {
  en: {
    upcoming: 'Your plan access ends soon',
    expired: 'Your plan access has changed',
    upcomingBody: '{plan} access ends on {date}. Review your plan in Billing.',
    expiredBody: '{plan} access ended on {date}. Your current plan is {fallback}. Your records are retained.',
    cta: 'Open billing',
  },
  hi: {
    upcoming: 'आपके प्लान की अवधि जल्द पूरी होगी',
    expired: 'आपका उपलब्ध प्लान बदल गया है',
    upcomingBody: '{plan} की पहुँच {date} को समाप्त होगी। बिलिंग में अपना प्लान देखें।',
    expiredBody: '{plan} की पहुँच {date} को समाप्त हुई। अब आपका प्लान {fallback} है। आपके रिकॉर्ड सुरक्षित हैं।',
    cta: 'बिलिंग खोलें',
  },
  bn: {
    upcoming: 'আপনার প্ল্যানের মেয়াদ শীঘ্রই শেষ হবে',
    expired: 'আপনার উপলব্ধ প্ল্যান পরিবর্তিত হয়েছে',
    upcomingBody: '{plan}-এর সুবিধা {date}-এ শেষ হবে। বিলিংয়ে আপনার প্ল্যান দেখুন।',
    expiredBody: '{plan}-এর সুবিধা {date}-এ শেষ হয়েছে। এখন আপনার প্ল্যান {fallback}। আপনার রেকর্ড সংরক্ষিত আছে।',
    cta: 'বিলিং খুলুন',
  },
  mr: {
    upcoming: 'तुमच्या प्लॅनची मुदत लवकरच संपेल',
    expired: 'तुमचा उपलब्ध प्लॅन बदलला आहे',
    upcomingBody: '{plan} चा प्रवेश {date} रोजी संपेल. बिलिंगमध्ये तुमचा प्लॅन पहा.',
    expiredBody: '{plan} चा प्रवेश {date} रोजी संपला. आता तुमचा प्लॅन {fallback} आहे. तुमच्या नोंदी सुरक्षित आहेत.',
    cta: 'बिलिंग उघडा',
  },
  te: {
    upcoming: 'మీ ప్లాన్ గడువు త్వరలో ముగుస్తుంది',
    expired: 'మీ అందుబాటులో ఉన్న ప్లాన్ మారింది',
    upcomingBody: '{plan} యాక్సెస్ {date}న ముగుస్తుంది. బిల్లింగ్‌లో మీ ప్లాన్‌ను చూడండి.',
    expiredBody: '{plan} యాక్సెస్ {date}న ముగిసింది. ఇప్పుడు మీ ప్లాన్ {fallback}. మీ రికార్డులు భద్రంగా ఉన్నాయి.',
    cta: 'బిల్లింగ్ తెరవండి',
  },
  ta: {
    upcoming: 'உங்கள் திட்டக் காலம் விரைவில் முடிவடையும்',
    expired: 'உங்களுக்குக் கிடைக்கும் திட்டம் மாறியுள்ளது',
    upcomingBody: '{plan} அணுகல் {date} அன்று முடிவடையும். பில்லிங்கில் உங்கள் திட்டத்தைப் பார்க்கவும்.',
    expiredBody: '{plan} அணுகல் {date} அன்று முடிந்தது. இப்போது உங்கள் திட்டம் {fallback}. உங்கள் பதிவுகள் பாதுகாக்கப்படுகின்றன.',
    cta: 'பில்லிங்கைத் திறக்கவும்',
  },
  gu: {
    upcoming: 'તમારા પ્લાનની મુદત ટૂંક સમયમાં પૂરી થશે',
    expired: 'તમારો ઉપલબ્ધ પ્લાન બદલાયો છે',
    upcomingBody: '{plan}નો ઍક્સેસ {date}ના રોજ પૂરો થશે. બિલિંગમાં તમારો પ્લાન જુઓ.',
    expiredBody: '{plan}નો ઍક્સેસ {date}ના રોજ પૂરો થયો. હવે તમારો પ્લાન {fallback} છે. તમારા રેકોર્ડ સુરક્ષિત છે.',
    cta: 'બિલિંગ ખોલો',
  },
  kn: {
    upcoming: 'ನಿಮ್ಮ ಪ್ಲ್ಯಾನ್ ಅವಧಿ ಶೀಘ್ರದಲ್ಲೇ ಮುಗಿಯುತ್ತದೆ',
    expired: 'ನಿಮಗೆ ಲಭ್ಯವಿರುವ ಪ್ಲ್ಯಾನ್ ಬದಲಾಗಿದೆ',
    upcomingBody: '{plan} ಪ್ರವೇಶವು {date}ರಂದು ಮುಗಿಯುತ್ತದೆ. ಬಿಲ್ಲಿಂಗ್‌ನಲ್ಲಿ ನಿಮ್ಮ ಪ್ಲ್ಯಾನ್ ನೋಡಿ.',
    expiredBody: '{plan} ಪ್ರವೇಶವು {date}ರಂದು ಮುಗಿದಿದೆ. ಈಗ ನಿಮ್ಮ ಪ್ಲ್ಯಾನ್ {fallback}. ನಿಮ್ಮ ದಾಖಲೆಗಳನ್ನು ಉಳಿಸಲಾಗಿದೆ.',
    cta: 'ಬಿಲ್ಲಿಂಗ್ ತೆರೆಯಿರಿ',
  },
  ml: {
    upcoming: 'നിങ്ങളുടെ പ്ലാൻ കാലാവധി ഉടൻ അവസാനിക്കും',
    expired: 'നിങ്ങൾക്ക് ലഭ്യമായ പ്ലാൻ മാറിയിരിക്കുന്നു',
    upcomingBody: '{plan} പ്രവേശനം {date}ന് അവസാനിക്കും. ബില്ലിംഗിൽ നിങ്ങളുടെ പ്ലാൻ പരിശോധിക്കുക.',
    expiredBody: '{plan} പ്രവേശനം {date}ന് അവസാനിച്ചു. ഇപ്പോൾ നിങ്ങളുടെ പ്ലാൻ {fallback} ആണ്. നിങ്ങളുടെ രേഖകൾ നിലനിർത്തിയിരിക്കുന്നു.',
    cta: 'ബില്ലിംഗ് തുറക്കുക',
  },
  or: {
    upcoming: 'ଆପଣଙ୍କ ପ୍ଲାନ୍ ଅବଧି ଶୀଘ୍ର ଶେଷ ହେବ',
    expired: 'ଆପଣଙ୍କ ଉପଲବ୍ଧ ପ୍ଲାନ୍ ବଦଳିଛି',
    upcomingBody: '{plan} ପ୍ରବେଶ {date}ରେ ଶେଷ ହେବ। ବିଲିଂରେ ଆପଣଙ୍କ ପ୍ଲାନ୍ ଦେଖନ୍ତୁ।',
    expiredBody: '{plan} ପ୍ରବେଶ {date}ରେ ଶେଷ ହୋଇଛି। ଏବେ ଆପଣଙ୍କ ପ୍ଲାନ୍ {fallback}। ଆପଣଙ୍କ ରେକର୍ଡ ସୁରକ୍ଷିତ ଅଛି।',
    cta: 'ବିଲିଂ ଖୋଲନ୍ତୁ',
  },
  pa: {
    upcoming: 'ਤੁਹਾਡੇ ਪਲਾਨ ਦੀ ਮਿਆਦ ਜਲਦੀ ਮੁੱਕੇਗੀ',
    expired: 'ਤੁਹਾਡਾ ਉਪਲਬਧ ਪਲਾਨ ਬਦਲ ਗਿਆ ਹੈ',
    upcomingBody: '{plan} ਦੀ ਪਹੁੰਚ {date} ਨੂੰ ਮੁੱਕੇਗੀ। ਬਿਲਿੰਗ ਵਿੱਚ ਆਪਣਾ ਪਲਾਨ ਵੇਖੋ।',
    expiredBody: '{plan} ਦੀ ਪਹੁੰਚ {date} ਨੂੰ ਮੁੱਕ ਗਈ। ਹੁਣ ਤੁਹਾਡਾ ਪਲਾਨ {fallback} ਹੈ। ਤੁਹਾਡੇ ਰਿਕਾਰਡ ਸੁਰੱਖਿਅਤ ਹਨ।',
    cta: 'ਬਿਲਿੰਗ ਖੋਲ੍ਹੋ',
  },
  as: {
    upcoming: 'আপোনাৰ প্লেনৰ ম্যাদ সোনকালে শেষ হ’ব',
    expired: 'আপোনাৰ উপলব্ধ প্লেন সলনি হৈছে',
    upcomingBody: '{plan}ৰ প্ৰৱেশ {date}ত শেষ হ’ব। বিলিঙত আপোনাৰ প্লেন চাওক।',
    expiredBody: '{plan}ৰ প্ৰৱেশ {date}ত শেষ হৈছে। এতিয়া আপোনাৰ প্লেন {fallback}। আপোনাৰ ৰেকৰ্ড সংৰক্ষিত আছে।',
    cta: 'বিলিং খোলক',
  },
  ur: {
    upcoming: 'آپ کے پلان کی مدت جلد ختم ہوگی',
    expired: 'آپ کا دستیاب پلان بدل گیا ہے',
    upcomingBody: '{plan} کی رسائی {date} کو ختم ہوگی۔ بلنگ میں اپنا پلان دیکھیں۔',
    expiredBody: '{plan} کی رسائی {date} کو ختم ہوئی۔ اب آپ کا پلان {fallback} ہے۔ آپ کے ریکارڈ محفوظ ہیں۔',
    cta: 'بلنگ کھولیں',
  },
};

export function billingNoticeCopy(locale: string, milestone: NoticeMilestone, plan: string, fallback: string, endsAt: Date) {
  const language = locale.toLowerCase().split(/[-_]/)[0];
  const selected = copy[language] ?? copy.en;
  const date =
    new Intl.DateTimeFormat(copy[language] ? language : 'en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    }).format(endsAt) + ' IST';
  const body = (milestone === 0 ? selected.expiredBody : selected.upcomingBody).replace('{plan}', plan).replace('{date}', date).replace('{fallback}', fallback);
  return { title: milestone === 0 ? selected.expired : selected.upcoming, body, cta: selected.cta, language };
}
