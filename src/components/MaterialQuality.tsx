import {materialQuality} from '@/lib/content-quality';
import {approveMaterialQuality} from '@/lib/quality-actions';
import {editorialFeedbackAction} from '@/lib/editorial/actions';
import {SubmitButton} from './SubmitButton';
export async function MaterialQuality({orgId,id,editable}:{orgId:string;id:string;editable:boolean}){
 const report=await materialQuality(orgId,id);if(!report.hasText)return null;
 return <section className={`space-y-3 rounded-2xl p-4 ${report.warnings.length?'bg-warn-soft':'bg-tile'}`}><h3 className="font-medium">Редакторская проверка</h3>
 {report.review&&<p className="text-sm text-ink2">{report.review.status==='passed'?'Автоматическая проверка пройдена':report.review.status==='repaired'?'Текст автоматически исправлен и проверен повторно':'Нужна проверка редактором'}</p>}
 {!!report.warnings.length&&<ul className="list-disc space-y-2 pl-5 text-sm">{report.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul>}
 <p className="text-xs text-ink2">Проверяются соответствие заданию, голос бренда и опора на источники. Автоматическая проверка не заменяет проверку фактов человеком. Генерация включает до одного автоисправления без дополнительного списания.</p>
 {report.approved?<p className="text-sm text-good">Текущий текст проверен редактором</p>:editable&&!report.pending&&report.requiresReview&&<form action={approveMaterialQuality}><input type="hidden" name="item" value={id}/><SubmitButton className="btn btn-ghost">Я проверил факты и разрешаю публикацию</SubmitButton></form>}
 {editable&&!report.pending&&<form action={editorialFeedbackAction} className="flex flex-wrap gap-2"><input type="hidden" name="item" value={id}/><SubmitButton name="mode" value="accepted" className="chip">Текст подходит</SubmitButton><SubmitButton name="mode" value="rejected" className="chip">Нужно доработать</SubmitButton><SubmitButton name="mode" value="example" className="chip">Одобрить и запомнить как пример бренда</SubmitButton></form>}
 </section>;
}
