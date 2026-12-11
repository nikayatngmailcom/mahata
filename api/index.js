"use strict";

/**
 * نقطة دخول Vercel الوحيدة للـ API.
 *
 * كل طلبات /api/* تُوجَّه إلى هذه الدالة التي تستدعي نفس المعالج المحلي
 * في backup-server/server.js — أي لا يوجد كود مختلف بين التشغيل المحلي وVercel.
 */

module.exports = require("../backup-server/server").handle;
