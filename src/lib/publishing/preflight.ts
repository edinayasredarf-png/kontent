import { toPlain } from "./format";
export interface PreflightInput {text:string;kind:string;images:number;availableImages:number;video?:boolean;sourceIncomplete?:boolean}
export function checkPublication(input:PreflightInput,platform:string):{errors:string[];warnings:string[]}{
 const errors:string[]=[],warnings:string[]=[],text=toPlain(input.text);
 if(!text.trim()&&!input.images&&!input.video)errors.push('Материал пустой');
 if(input.images!==input.availableImages)errors.push('Часть изображений отсутствует. Восстановите их перед отправкой');
 if(input.kind==='carousel'&&!input.images)errors.push('У карусели нет готовых слайдов');
 const limits:Record<string,number>={discord:2000,threads:500,instagram:2200,pinterest:800,ok:10000};
 if(limits[platform]&&[...text].length>limits[platform])errors.push(`Текст длиннее ${limits[platform]} символов. Создайте сокращённый вариант для площадки`);
 const counts:Record<string,number>={pinterest:5,discord:10,instagram:10,vk:10,ok:10,threads:20,telegram:10,max:10};
 if(counts[platform]&&input.images>counts[platform])errors.push(`Площадка принимает максимум ${counts[platform]} изображений`);
 if(['instagram','pinterest'].includes(platform)&&!input.images)errors.push('Для этой площадки нужно изображение');
 if(/\b(?:localhost|0\.0\.0\.0|127\.0\.0\.1)\b/i.test(text))errors.push('В тексте обнаружена локальная ссылка. Замените её публичным адресом');
 if(/\[(?:вставьте|название компании|ссылка|имя|цена)[^\]]*\]/i.test(text))errors.push('В тексте остались незаполненные шаблоны');
 if(input.sourceIncomplete)warnings.push('Источник прочитан не полностью. Проверьте утверждения перед публикацией');
 return{errors,warnings};
}
