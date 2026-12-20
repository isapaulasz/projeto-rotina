/**
 * Notificador do agendador no PC — mesma classe compartilhada com o Worker.
 * Aceita as assinaturas antigas (`new NotificadorTelegram(bot, db)` dos testes)
 * e a nova (`new NotificadorTelegram(sql, telegram)`).
 */
export { NotificadorTelegram } from "@rotina/api";
