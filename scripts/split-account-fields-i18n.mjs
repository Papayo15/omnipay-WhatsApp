// Divide la recolección de cuenta en un dato por mensaje (US/GB) y quita el BIC opcional
// de SEPA (ya no se pide) — 19 idiomas.
import { readFileSync, writeFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const __dir = dirname(fileURLToPath(import.meta.url));
const MSG   = join(__dir, "../messages");

const KEYS = {
  en: {
    ask_routing_number: "Send me the recipient's Routing Number.",
    ask_sort_code: "Send me the recipient's Sort Code.",
    ask_account_number: "Now send me the Account Number.",
    ask_account_sepa: "Send me the recipient's IBAN.",
  },
  es: {
    ask_routing_number: "Envíame el Routing Number de tu destinatario.",
    ask_sort_code: "Envíame el Sort Code de tu destinatario.",
    ask_account_number: "Ahora envíame el Account Number.",
    ask_account_sepa: "Envíame el IBAN de tu destinatario.",
  },
  pt: {
    ask_routing_number: "Envie o Routing Number do destinatário.",
    ask_sort_code: "Envie o Sort Code do destinatário.",
    ask_account_number: "Agora envie o Account Number.",
    ask_account_sepa: "Envie o IBAN do destinatário.",
  },
  fr: {
    ask_routing_number: "Envoyez le Routing Number du bénéficiaire.",
    ask_sort_code: "Envoyez le Sort Code du bénéficiaire.",
    ask_account_number: "Envoyez maintenant l'Account Number.",
    ask_account_sepa: "Envoyez l'IBAN du bénéficiaire.",
  },
  de: {
    ask_routing_number: "Senden Sie die Routing Number des Empfängers.",
    ask_sort_code: "Senden Sie den Sort Code des Empfängers.",
    ask_account_number: "Jetzt senden Sie die Account Number.",
    ask_account_sepa: "Senden Sie die IBAN des Empfängers.",
  },
  it: {
    ask_routing_number: "Invia il Routing Number del destinatario.",
    ask_sort_code: "Invia il Sort Code del destinatario.",
    ask_account_number: "Ora invia l'Account Number.",
    ask_account_sepa: "Invia l'IBAN del destinatario.",
  },
  nl: {
    ask_routing_number: "Stuur het Routing Number van de ontvanger.",
    ask_sort_code: "Stuur de Sort Code van de ontvanger.",
    ask_account_number: "Stuur nu het Account Number.",
    ask_account_sepa: "Stuur het IBAN van de ontvanger.",
  },
  ja: {
    ask_routing_number: "受取人のRouting Numberを送ってください。",
    ask_sort_code: "受取人のSort Codeを送ってください。",
    ask_account_number: "次にAccount Numberを送ってください。",
    ask_account_sepa: "受取人のIBANを送ってください。",
  },
  ko: {
    ask_routing_number: "수취인의 Routing Number를 보내주세요.",
    ask_sort_code: "수취인의 Sort Code를 보내주세요.",
    ask_account_number: "이제 Account Number를 보내주세요.",
    ask_account_sepa: "수취인의 IBAN을 보내주세요.",
  },
  zh: {
    ask_routing_number: "请发送收款人的Routing Number。",
    ask_sort_code: "请发送收款人的Sort Code。",
    ask_account_number: "现在请发送Account Number。",
    ask_account_sepa: "请发送收款人的IBAN。",
  },
  hi: {
    ask_routing_number: "प्राप्तकर्ता का Routing Number भेजें।",
    ask_sort_code: "प्राप्तकर्ता का Sort Code भेजें।",
    ask_account_number: "अब Account Number भेजें।",
    ask_account_sepa: "प्राप्तकर्ता का IBAN भेजें।",
  },
  ar: {
    ask_routing_number: "أرسل Routing Number الخاص بالمستفيد.",
    ask_sort_code: "أرسل Sort Code الخاص بالمستفيد.",
    ask_account_number: "الآن أرسل Account Number.",
    ask_account_sepa: "أرسل IBAN الخاص بالمستفيد.",
  },
  tr: {
    ask_routing_number: "Alıcının Routing Number'ını gönderin.",
    ask_sort_code: "Alıcının Sort Code'unu gönderin.",
    ask_account_number: "Şimdi Account Number'ı gönderin.",
    ask_account_sepa: "Alıcının IBAN'ını gönderin.",
  },
  ru: {
    ask_routing_number: "Пришлите Routing Number получателя.",
    ask_sort_code: "Пришлите Sort Code получателя.",
    ask_account_number: "Теперь пришлите Account Number.",
    ask_account_sepa: "Пришлите IBAN получателя.",
  },
  vi: {
    ask_routing_number: "Gửi Routing Number của người nhận.",
    ask_sort_code: "Gửi Sort Code của người nhận.",
    ask_account_number: "Bây giờ gửi Account Number.",
    ask_account_sepa: "Gửi IBAN của người nhận.",
  },
  id: {
    ask_routing_number: "Kirim Routing Number milik penerima.",
    ask_sort_code: "Kirim Sort Code milik penerima.",
    ask_account_number: "Sekarang kirim Account Number.",
    ask_account_sepa: "Kirim IBAN penerima.",
  },
  am: {
    ask_routing_number: "የተቀባዩን Routing Number ይላኩ።",
    ask_sort_code: "የተቀባዩን Sort Code ይላኩ።",
    ask_account_number: "አሁን Account Number ይላኩ።",
    ask_account_sepa: "የተቀባዩን IBAN ይላኩ።",
  },
  ha: {
    ask_routing_number: "Aiko Routing Number na wanda za a biya.",
    ask_sort_code: "Aiko Sort Code na wanda za a biya.",
    ask_account_number: "Yanzu aiko Account Number.",
    ask_account_sepa: "Aiko IBAN na wanda za a biya.",
  },
  sw: {
    ask_routing_number: "Tuma Routing Number ya mpokeaji.",
    ask_sort_code: "Tuma Sort Code ya mpokeaji.",
    ask_account_number: "Sasa tuma Account Number.",
    ask_account_sepa: "Tuma IBAN ya mpokeaji.",
  },
};

for (const [lang, keys] of Object.entries(KEYS)) {
  const path = join(MSG, `${lang}.json`);
  const json = JSON.parse(readFileSync(path, "utf8"));
  Object.assign(json.whatsapp, keys);
  writeFileSync(path, JSON.stringify(json, null, 2) + "\n", "utf8");
  console.log(`✓ ${lang}.json`);
}
