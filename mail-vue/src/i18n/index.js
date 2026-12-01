import { createI18n } from 'vue-i18n';
import en from './en.js'
import zh from './zh.js'
import zhTW from './zh-TW.js'
import ja from './ja.js'
const i18n = createI18n({
    legacy: false,
    messages: {
        zh,
        en,
        'zh-TW': zhTW,
        ja
    },
});

export default i18n;