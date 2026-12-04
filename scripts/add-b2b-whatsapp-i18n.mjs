// One-shot: adds the 5 new "whatsapp" namespace keys needed for the B2B (business payment)
// WhatsApp flow — entry point, amount prompt, recipient-business-name prompt, and the KYB
// link notice + tip. Mirrors the existing individual KYC keys (ask_recipient_name,
// kyc_needed, kyc_needed_tip) but worded for a business sender/recipient.
import { readFileSync, writeFileSync } from "fs";

const T = {
  es: {
    ask_business_name: "🏢 Pago empresarial. ¿Cuál es el nombre de tu empresa (la que envía el pago)?",
    ask_business_amount: "Perfecto, {business}. Ahora dime el monto, la moneda y el país de la empresa que recibe el pago. Ej: *5000 USD México*",
    ask_recipient_business_name: "¿Cuál es el nombre de la empresa que recibe el pago?",
    kyb_needed: "Para completar tu primer pago empresarial necesitas verificar tu empresa (KYB) — esto solo se hace una vez. Abre este link: {link}",
    kyb_needed_tip: "💡 Al terminar, toca \"Continuar\" en la pantalla de verificación. Si la ventana se cierra sola, no pasa nada — vuelve a este chat y seguimos donde quedamos.",
  },
  en: {
    ask_business_name: "🏢 Business payment. What's the name of your company (the one sending the payment)?",
    ask_business_amount: "Great, {business}. Now tell me the amount, currency, and country of the company receiving the payment. Ex: *5000 USD Mexico*",
    ask_recipient_business_name: "What's the name of the company receiving the payment?",
    kyb_needed: "To complete your first business payment you need to verify your company (KYB) — this only happens once. Open this link: {link}",
    kyb_needed_tip: "💡 When you're done, tap \"Continue\" on the verification screen. If the window closes on its own, that's fine — come back to this chat and we'll pick up where we left off.",
  },
  de: {
    ask_business_name: "🏢 Geschäftszahlung. Wie heißt dein Unternehmen (das, das die Zahlung sendet)?",
    ask_business_amount: "Perfekt, {business}. Nenn mir jetzt den Betrag, die Währung und das Land des empfangenden Unternehmens. Bsp.: *5000 USD Mexiko*",
    ask_recipient_business_name: "Wie heißt das Unternehmen, das die Zahlung empfängt?",
    kyb_needed: "Um deine erste Geschäftszahlung abzuschließen, muss dein Unternehmen verifiziert werden (KYB) — das passiert nur einmal. Öffne diesen Link: {link}",
    kyb_needed_tip: "💡 Tippe danach auf \"Weiter\" im Verifizierungsbildschirm. Falls sich das Fenster von selbst schließt, ist das kein Problem — komm einfach zu diesem Chat zurück.",
  },
  fr: {
    ask_business_name: "🏢 Paiement professionnel. Quel est le nom de votre entreprise (celle qui envoie le paiement) ?",
    ask_business_amount: "Parfait, {business}. Indiquez-moi maintenant le montant, la devise et le pays de l'entreprise qui reçoit le paiement. Ex : *5000 USD Mexique*",
    ask_recipient_business_name: "Quel est le nom de l'entreprise qui reçoit le paiement ?",
    kyb_needed: "Pour finaliser votre premier paiement professionnel, vous devez vérifier votre entreprise (KYB) — cela ne se fait qu'une seule fois. Ouvrez ce lien : {link}",
    kyb_needed_tip: "💡 Une fois terminé, appuyez sur \"Continuer\" sur l'écran de vérification. Si la fenêtre se ferme toute seule, ce n'est pas grave — revenez à cette conversation.",
  },
  it: {
    ask_business_name: "🏢 Pagamento aziendale. Qual è il nome della tua azienda (quella che invia il pagamento)?",
    ask_business_amount: "Perfetto, {business}. Ora dimmi l'importo, la valuta e il paese dell'azienda che riceve il pagamento. Es: *5000 USD Messico*",
    ask_recipient_business_name: "Qual è il nome dell'azienda che riceve il pagamento?",
    kyb_needed: "Per completare il tuo primo pagamento aziendale devi verificare la tua azienda (KYB) — si fa solo una volta. Apri questo link: {link}",
    kyb_needed_tip: "💡 Al termine, tocca \"Continua\" nella schermata di verifica. Se la finestra si chiude da sola, va bene lo stesso — torna in questa chat.",
  },
  nl: {
    ask_business_name: "🏢 Zakelijke betaling. Wat is de naam van je bedrijf (degene die de betaling verstuurt)?",
    ask_business_amount: "Perfect, {business}. Geef me nu het bedrag, de valuta en het land van het bedrijf dat de betaling ontvangt. Bijv: *5000 USD Mexico*",
    ask_recipient_business_name: "Wat is de naam van het bedrijf dat de betaling ontvangt?",
    kyb_needed: "Om je eerste zakelijke betaling te voltooien, moet je je bedrijf verifiëren (KYB) — dit gebeurt maar één keer. Open deze link: {link}",
    kyb_needed_tip: "💡 Tik daarna op \"Doorgaan\" op het verificatiescherm. Als het venster vanzelf sluit, is dat geen probleem — kom terug naar deze chat.",
  },
  pt: {
    ask_business_name: "🏢 Pagamento empresarial. Qual é o nome da sua empresa (a que está enviando o pagamento)?",
    ask_business_amount: "Perfeito, {business}. Agora me diga o valor, a moeda e o país da empresa que recebe o pagamento. Ex: *5000 USD México*",
    ask_recipient_business_name: "Qual é o nome da empresa que recebe o pagamento?",
    kyb_needed: "Para concluir seu primeiro pagamento empresarial, você precisa verificar sua empresa (KYB) — isso acontece só uma vez. Abra este link: {link}",
    kyb_needed_tip: "💡 Ao terminar, toque em \"Continuar\" na tela de verificação. Se a janela fechar sozinha, não tem problema — volte para este chat.",
  },
  tr: {
    ask_business_name: "🏢 İşletme ödemesi. Şirketinizin adı nedir (ödemeyi gönderen)?",
    ask_business_amount: "Harika, {business}. Şimdi ödemeyi alan şirketin tutarını, para birimini ve ülkesini söyle. Örn: *5000 USD Meksika*",
    ask_recipient_business_name: "Ödemeyi alan şirketin adı nedir?",
    kyb_needed: "İlk işletme ödemenizi tamamlamak için şirketinizi doğrulamanız gerekiyor (KYB) — bu sadece bir kez yapılır. Bu linki açın: {link}",
    kyb_needed_tip: "💡 Bitirdikten sonra doğrulama ekranında \"Devam\"a dokun. Pencere kendiliğinden kapanırsa sorun değil — bu sohbete geri dön.",
  },
  ru: {
    ask_business_name: "🏢 Бизнес-платёж. Как называется ваша компания (та, что отправляет платёж)?",
    ask_business_amount: "Отлично, {business}. Теперь укажите сумму, валюту и страну компании-получателя. Пример: *5000 USD Мексика*",
    ask_recipient_business_name: "Как называется компания-получатель платежа?",
    kyb_needed: "Чтобы завершить первый бизнес-платёж, нужно верифицировать компанию (KYB) — это происходит только один раз. Откройте эту ссылку: {link}",
    kyb_needed_tip: "💡 После завершения нажмите \"Продолжить\" на экране верификации. Если окно закроется само, ничего страшного — вернитесь в этот чат.",
  },
  vi: {
    ask_business_name: "🏢 Thanh toán doanh nghiệp. Tên công ty của bạn là gì (công ty gửi thanh toán)?",
    ask_business_amount: "Tuyệt, {business}. Bây giờ cho tôi biết số tiền, loại tiền tệ và quốc gia của công ty nhận thanh toán. VD: *5000 USD Mexico*",
    ask_recipient_business_name: "Tên công ty nhận thanh toán là gì?",
    kyb_needed: "Để hoàn tất khoản thanh toán doanh nghiệp đầu tiên, bạn cần xác minh công ty (KYB) — việc này chỉ làm một lần. Mở liên kết này: {link}",
    kyb_needed_tip: "💡 Sau khi hoàn tất, nhấn \"Tiếp tục\" trên màn hình xác minh. Nếu cửa sổ tự đóng, không sao cả — quay lại cuộc trò chuyện này.",
  },
  id: {
    ask_business_name: "🏢 Pembayaran bisnis. Siapa nama perusahaan Anda (yang mengirim pembayaran)?",
    ask_business_amount: "Bagus, {business}. Sekarang beri tahu saya jumlah, mata uang, dan negara perusahaan yang menerima pembayaran. Contoh: *5000 USD Meksiko*",
    ask_recipient_business_name: "Siapa nama perusahaan yang menerima pembayaran?",
    kyb_needed: "Untuk menyelesaikan pembayaran bisnis pertama Anda, perusahaan Anda perlu diverifikasi (KYB) — ini hanya terjadi sekali. Buka tautan ini: {link}",
    kyb_needed_tip: "💡 Setelah selesai, ketuk \"Lanjutkan\" di layar verifikasi. Jika jendela tertutup sendiri, tidak masalah — kembali ke chat ini.",
  },
  ja: {
    ask_business_name: "🏢 法人送金です。お支払いを送る会社名を教えてください。",
    ask_business_amount: "ありがとうございます、{business}様。次に、お支払いを受け取る会社の金額・通貨・国を教えてください。例：*5000 USD メキシコ*",
    ask_recipient_business_name: "お支払いを受け取る会社名は何ですか？",
    kyb_needed: "初めての法人送金を完了するには、会社の確認（KYB）が必要です — これは一度だけです。こちらのリンクを開いてください：{link}",
    kyb_needed_tip: "💡 完了したら、確認画面で「続ける」をタップしてください。ウィンドウが自動的に閉じても問題ありません — このチャットに戻ってきてください。",
  },
  ko: {
    ask_business_name: "🏢 법인 송금입니다. 결제를 보내는 회사명이 무엇인가요?",
    ask_business_amount: "좋습니다, {business}님. 이제 결제를 받는 회사의 금액, 통화, 국가를 알려주세요. 예: *5000 USD 멕시코*",
    ask_recipient_business_name: "결제를 받는 회사명이 무엇인가요?",
    kyb_needed: "첫 법인 결제를 완료하려면 회사 인증(KYB)이 필요합니다 — 이는 한 번만 진행됩니다. 이 링크를 열어주세요: {link}",
    kyb_needed_tip: "💡 완료 후 인증 화면에서 \"계속\"을 눌러주세요. 창이 저절로 닫혀도 괜찮습니다 — 이 채팅으로 돌아오세요.",
  },
  zh: {
    ask_business_name: "🏢 企业付款。请问您公司的名称是什么（发送付款的公司）？",
    ask_business_amount: "好的，{business}。现在请告诉我收款公司的金额、货币和国家。例如：*5000 USD 墨西哥*",
    ask_recipient_business_name: "收款公司的名称是什么？",
    kyb_needed: "要完成您的首次企业付款，需要验证您的公司（KYB）——此操作仅需一次。请打开此链接：{link}",
    kyb_needed_tip: "💡 完成后，在验证页面点击“继续”。如果窗口自动关闭也没关系——请返回此聊天。",
  },
  hi: {
    ask_business_name: "🏢 व्यापारिक भुगतान। आपकी कंपनी का नाम क्या है (जो भुगतान भेज रही है)?",
    ask_business_amount: "बढ़िया, {business}। अब मुझे भुगतान प्राप्त करने वाली कंपनी की राशि, मुद्रा और देश बताएं। उदा: *5000 USD मेक्सिको*",
    ask_recipient_business_name: "भुगतान प्राप्त करने वाली कंपनी का नाम क्या है?",
    kyb_needed: "अपना पहला व्यापारिक भुगतान पूरा करने के लिए आपको अपनी कंपनी सत्यापित करनी होगी (KYB) — यह केवल एक बार होता है। यह लिंक खोलें: {link}",
    kyb_needed_tip: "💡 पूरा होने पर, सत्यापन स्क्रीन पर \"जारी रखें\" पर टैप करें। अगर विंडो अपने आप बंद हो जाए, तो कोई बात नहीं — इस चैट पर वापस आ जाएं।",
  },
  ar: {
    ask_business_name: "🏢 دفعة تجارية. ما اسم شركتك (الشركة التي ترسل الدفعة)؟",
    ask_business_amount: "رائع، {business}. الآن أخبرني بالمبلغ والعملة وبلد الشركة المستلمة للدفعة. مثال: *5000 USD المكسيك*",
    ask_recipient_business_name: "ما اسم الشركة التي تستلم الدفعة؟",
    kyb_needed: "لإكمال أول دفعة تجارية، يجب التحقق من شركتك (KYB) — يحدث هذا مرة واحدة فقط. افتح هذا الرابط: {link}",
    kyb_needed_tip: "💡 بعد الانتهاء، اضغط على \"متابعة\" في شاشة التحقق. إذا أُغلقت النافذة تلقائيًا، فلا مشكلة — عد إلى هذه المحادثة.",
  },
  am: {
    ask_business_name: "🏢 የንግድ ክፍያ። የድርጅትዎ ስም ማን ነው (ክፍያውን የሚልከው)?",
    ask_business_amount: "በጣም ጥሩ፣ {business}። አሁን ክፍያውን የሚቀበለውን ድርጅት መጠን፣ ገንዘብ እና ሀገር ይንገሩኝ። ምሳሌ፦ *5000 USD ሜክሲኮ*",
    ask_recipient_business_name: "ክፍያውን የሚቀበለው ድርጅት ስም ማን ነው?",
    kyb_needed: "የመጀመሪያ የንግድ ክፍያዎን ለማጠናቀቅ ድርጅትዎ መረጋገጥ አለበት (KYB) — ይህ አንድ ጊዜ ብቻ ይከናወናል። ይህን ሊንክ ይክፈቱ፦ {link}",
    kyb_needed_tip: "💡 ከጨረሱ በኋላ፣ በማረጋገጫ ገጹ ላይ \"ቀጥል\"ን ይንኩ። መስኮቱ በራሱ ቢዘጋ ምንም አይደለም — ወደዚህ ውይይት ይመለሱ።",
  },
  ha: {
    ask_business_name: "🏢 Biyan kuɗin kasuwanci. Menene sunan kamfaninka (wanda ke tura biyan kuɗin)?",
    ask_business_amount: "Madalla, {business}. Yanzu faɗa mini adadin kuɗi, kuɗin da ake amfani da shi, da ƙasar kamfanin da ke karɓar biyan kuɗin. Misali: *5000 USD Mexico*",
    ask_recipient_business_name: "Menene sunan kamfanin da ke karɓar biyan kuɗin?",
    kyb_needed: "Don kammala biyan kuɗin kasuwanci na farko, dole ne a tabbatar da kamfaninka (KYB) — wannan yana faruwa sau ɗaya kawai. Buɗe wannan hanyar haɗi: {link}",
    kyb_needed_tip: "💡 Bayan ka gama, danna \"Ci gaba\" a allon tabbatarwa. Idan taga ya rufe da kansa, babu matsala — koma wannan taɗi.",
  },
  sw: {
    ask_business_name: "🏢 Malipo ya biashara. Jina la kampuni yako ni nani (inayotuma malipo)?",
    ask_business_amount: "Vizuri, {business}. Sasa niambie kiasi, sarafu, na nchi ya kampuni inayopokea malipo. Mfano: *5000 USD Mexico*",
    ask_recipient_business_name: "Jina la kampuni inayopokea malipo ni nani?",
    kyb_needed: "Ili kukamilisha malipo yako ya kwanza ya biashara, kampuni yako inahitaji kuthibitishwa (KYB) — hii hutokea mara moja tu. Fungua kiungo hiki: {link}",
    kyb_needed_tip: "💡 Ukimaliza, gusa \"Endelea\" kwenye skrini ya uthibitishaji. Ikiwa dirisha litafunga lenyewe, si tatizo — rudi kwenye mazungumzo haya.",
  },
};

for (const [locale, keys] of Object.entries(T)) {
  const path = `messages/${locale}.json`;
  const json = JSON.parse(readFileSync(path, "utf8"));
  Object.assign(json.whatsapp, keys);
  writeFileSync(path, JSON.stringify(json, null, 2) + "\n");
  console.log(`✓ ${locale}.json`);
}
