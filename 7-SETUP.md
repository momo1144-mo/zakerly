# إعداد فايربيز لمنصة ذاكرلي

## 1. إنشاء المشروع

1. افتح [console.firebase.google.com](https://console.firebase.google.com) بحساب جوجل.
2. **Add project** ← الاسم: `zakerly` ← عطّل Google Analytics (اختياري) ← Create.

## 2. المصادقة (Authentication)

1. من القائمة: **Build ← Authentication ← Get started**.
2. فعّل **Email/Password**.

## 3. قاعدة البيانات (Firestore)

1. **Build ← Firestore Database ← Create database**.
2. اختر **Start in production mode** والمنطقة `eur3 (europe-west)`.

قواعد الأمان المقترحة (Firestore ← Rules):

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // الأكواد: قراءة فقط للتحقق، وتُستهلك مرة واحدة
    match /codes/{code} {
      allow read: if true;
      allow update: if request.auth != null
        && resource.data.used == false
        && request.resource.data.used == true
        && request.resource.data.email == request.auth.token.email;
      allow create, delete: if false; // من لوحة الإدارة فقط (Admin SDK)
    }
    match /users/{uid} {
      allow read, write: if request.auth != null && request.auth.uid == uid;
    }
    match /questions/{doc} {
      allow create: if request.auth != null;
      allow read: if false;
    }
    match /subscriptions/{doc} {
      allow read: if request.auth != null;
      allow write: if false; // من لوحة الإدارة فقط
    }
  }
}
```

## 4. الاستضافة (Hosting)

```bash
npm install -g firebase-tools
firebase login
firebase init hosting   # المجلد العام: . (جذر المشروع)، تطبيق صفحة واحدة: لا
firebase deploy
```

اللينك النهائي: `https://zakerly.web.app`

## 5. ربط التطبيق

من **Project settings ← General ← Your apps ← Web app** انسخ الإعدادات والصقها في `firebase-config.js`.

## 6. مفاتيح الذكاء الاصطناعي المجانية

- **Gemini**: [aistudio.google.com](https://aistudio.google.com) ← Get API key (مجاني، بحدود استخدام يومية).
- **Groq**: [console.groq.com](https://console.groq.com) ← API Keys (مجاني، سريع جدًا).

ضعهما من **لوحة الإدارة ← النماذج** داخل التطبيق. بدون مفاتيح يعمل المحرك الداخلي تلقائيًا.

## 7. الدفع (قريبًا)

للاشتراكات الحقيقية في مصر: Paymob أو Fawry (بطاقات + محافظ إلكترونية + انستاباي). حاليًا الاشتراك تجريبي فوري من صفحة الباقات.
