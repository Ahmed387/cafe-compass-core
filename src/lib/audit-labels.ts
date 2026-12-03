/** Shared, human-friendly wording for audit-log rows (page + dashboard card). */
export type Translate = (key: string) => string;

export function humanizeAudit(value: string) {
  return value
    .replace(/[._]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

/** Whole phrases for actions whose words don't translate one by one. */
const AR_ACTIONS: Record<string, string> = {
  SOFT_OPENING_SALE: "بيع في الافتتاح التجريبي",
  "order.delivered": "تسليم طلب",
  "pos.stock_override": "تجاوز المخزون في الكاشير",
  "product_recipe.save": "حفظ وصفة منتج",
  "inventory.waste_pct": "تعديل نسبة الهالك",
  "product.studio_update": "تعديل منتج",
  "product.studio_create": "إضافة منتج",
  "shift.roster": "تعديل طاقم الوردية",
  "refund.bearer_set": "تحديد مين يتحمل المرتجع",
  "refund.bearer_changed": "تغيير مين يتحمل المرتجع",
  "hr.employee_update": "تعديل بيانات موظف",
  "nav.override": "تغيير ظهور صفحة لمستخدم",
  "payroll.advance_create": "تسجيل سلفة",
  "payroll.advance_update": "تعديل سلفة",
  "payroll.advance_cancel": "إلغاء سلفة",
  "payroll.advance_reopen": "إعادة فتح سلفة",
  "payroll.cancel_duplicate": "إلغاء مرتب مكرر",
  "cash_txn.redated": "تغيير تاريخ حركة خزنة",
  "cash_txn.adjustment": "تسوية في الخزنة",
  "partner.managing_on": "تفعيل شريك مدير",
  "partner.managing_off": "إلغاء شريك مدير",
  "super_admin.managing_on": "تفعيل إدارة السوبر أدمن",
  "super_admin.managing_off": "إلغاء إدارة السوبر أدمن",
  "partner_tab.charge": "تسجيل على حساب شريك",
  "partner.capital_contribution": "مساهمة رأس مال",
  "partner.link_account": "ربط شريك بحساب",
  "partner.visibility": "تغيير الشريك يشوف إيه",
  "partner.withdrawal_request": "طلب سحب أرباح",
  "partner.withdrawal_approve": "موافقة على سحب أرباح",
  "partner.withdrawal_reject": "رفض سحب أرباح",
  "partner.create": "إضافة شريك",
  "finance.payout": "توزيع أرباح",
  "partner.linked_customer": "ربط شريك بعميل",
  "shift.close_from_invoices": "تقفيل وردية من الفواتير",
  "shift.force_close": "تقفيل وردية إجباري",
  "shift.electronic_fix": "تصحيح الدفع الإلكتروني للوردية",
  "shift.deposit_fix": "تصحيح توريد الوردية",
  "shift.handover": "تسليم وردية",
  "shift.corrected": "تصحيح وردية",
  "role.permissions_change": "تغيير صلاحيات دور",
  "roles.permission_added": "إضافة صلاحية",
  "roles.permission_removed": "شيل صلاحية",
  "user.roles_change": "تغيير أدوار مستخدم",
  "user.document_delete": "حذف مستند موظف",
  "order.record_missing_refund": "تسجيل مرتجع ناقص",
  "order.refund_items": "مرتجع أصناف",
  "order.refund_full": "مرتجع كامل",
  "order.table_change": "تغيير الترابيزة",
  "product.show_on_public_menu": "إظهار في المنيو العام",
  "product.hide_from_public_menu": "إخفاء من المنيو العام",
  product_sold_out: "تعليم منتج إنه خلص",
  product_back_in_stock: "رجوع منتج متاح",
  "treasury.settle_electronic": "تسوية الدفع الإلكتروني",
  "treasury.void_double_refund_out": "إلغاء مرتجع مكرر من الخزنة",
  "period.override_unlock": "فتح فترة مقفولة استثنائيًا",
  "period.adjustment_created": "تسوية على فترة",
  "offers.master_toggle": "تشغيل أو إيقاف كل العروض",
  "cashback.wallets_zeroed": "تصفير كل المحافظ",
  "cashback.reset": "تصفير تارجت الكاش باك",
  "customer.restored_name": "استرجاع اسم عميل",
  "inventory.stock_reset": "تصفير رصيد المخزن",
  "inventory.cost_fix": "تصحيح تكلفة صنف",
  "inventory.movement_edit": "تعديل حركة مخزن",
  "settings.operating_reserve": "تعديل الاحتياطي التشغيلي",
  "data.merge_live_site": "دمج بيانات الموقع",
  update_closing_cash: "تعديل نقدية التقفيل",
  delete_partner: "حذف شريك",
  set_salary_type: "تغيير نوع المرتب",
  reset_test_shift: "حذف وردية تجريبية",
  "attendance.upsert": "تسجيل حضور",
  "settings.receipt_footer": "تعديل رسالة أسفل الفاتورة",
  "settings.qr_menu_media": "تعديل موسيقى وخلفيات المنيو",
  "settings.update": "تعديل الإعدادات",
  "product.price_change": "تغيير سعر منتج",
  "employee.create": "إضافة موظف",
  "user.create": "إضافة حساب دخول",
  "user.email_change": "تغيير إيميل مستخدم",
  "user.password_reset": "تغيير باسورد مستخدم",
  "auth.password_reset": "تغيير الباسورد",
  "auth.logout": "تسجيل خروج",
};

const AR_WORDS: Record<string, string> = {
  create: "إضافة",
  update: "تعديل",
  delete: "حذف",
  archive: "أرشفة",
  cancel: "إلغاء",
  open: "فتح",
  close: "تقفيل",
  reopen: "إعادة فتح",
  relock: "إعادة قفل",
  enable: "تفعيل",
  disable: "إيقاف",
  deactivate: "إيقاف",
  deactivated: "إيقاف",
  approve: "اعتماد",
  run: "تشغيل",
  save: "حفظ",
  settings: "إعدادات",
  order: "طلب",
  orders: "الطلبات",
  shift: "وردية",
  shifts: "الورديات",
  user: "مستخدم",
  users: "المستخدمين",
  role: "دور",
  roles: "الأدوار",
  partner: "شريك",
  partners: "الشركاء",
  product: "منتج",
  products: "المنتجات",
  category: "قسم",
  supplier: "مورد",
  customer: "عميل",
  customers: "العملاء",
  expense: "مصروف",
  expenses: "المصروفات",
  period: "فترة",
  offer: "عرض",
  inventory: "المخزن",
  inventory_item: "صنف مخزن",
  inventory_items: "أصناف المخزن",
  modifier_group: "مجموعة إضافات",
  modifier_groups: "مجموعات الإضافات",
  modifier_option: "اختيار إضافة",
  modifier_options: "اختيارات الإضافات",
  loyalty: "الكاش باك",
  payroll: "المرتبات",
  hr: "الموارد البشرية",
  treasury: "الخزنة",
  governance: "الإدارة",
  offers: "العروض",
  operations: "التشغيل",
  attendance: "الحضور",
  purchase: "شراء",
  purchases: "المشتريات",
  stock_overrides: "تجاوز المخزون",
  stock_movements: "حركات المخزن",
  order_refunds: "المرتجعات",
  cash_transactions: "حركات الخزنة",
  order_items: "أصناف الطلبات",
  accounting_periods: "الفترات المحاسبية",
  categories: "الأقسام",
  partner_tab_orders: "طلبات حساب الشركاء",
  salary_payments: "صرف المرتبات",
  user_documents: "مستندات الموظفين",
  partner_capital_contributions: "مساهمات رأس المال",
  suppliers: "الموردين",
  app_settings: "الإعدادات",
  electronic_payment_settlements: "تسويات الدفع الإلكتروني",
  product_offers: "العروض",
  branch_stock: "رصيد الفرع",
  database: "قاعدة البيانات",
  user_profiles: "الموظفين",
  employee_advances: "السلف",
  pos: "الكاشير",
  auth: "الدخول",
  login: "دخول",
  logout: "خروج",
};

/** Arabic wording for a code like "category.archive" → "أرشفة قسم", built word by word. */
function arabicFor(code: string, kind: "action" | "noun"): string | undefined {
  if (kind === "action" && AR_ACTIONS[code]) return AR_ACTIONS[code];
  if (AR_WORDS[code]) return AR_WORDS[code];
  const parts = code.split(".");
  const words = parts.map((p) => AR_WORDS[p]);
  if (words.some((w) => !w)) return undefined;
  // "noun.verb" reads "verb noun" in Arabic.
  return kind === "action" && parts.length === 2 ? `${words[1]} ${words[0]}` : words.join(" ");
}

export function auditLabels(t: Translate, lang: "ar" | "en" = "ar") {
  const viaKey = (key: string, fallback: string, kind: "action" | "noun") => {
    const label = t(key);
    if (label !== key) return label;
    return (lang === "ar" ? arabicFor(fallback, kind) : undefined) ?? humanizeAudit(fallback);
  };

  return {
    action: (action: string) => viaKey(`audit.act.${action}`, action, "action"),
    module: (module: string) => viaKey(`audit.mod.${module}`, module, "noun"),
    entity: (entity: string | null, id: string | null) => {
      if (!entity) return "—";
      const name = viaKey(`audit.ent.${entity}`, entity, "noun");
      return id ? `${name} · ${id.slice(0, 8)}` : name;
    },
    tone: (action: string) => {
      if (/(cancel|void|refund|delete|waste|close|disable)/.test(action))
        return "destructive" as const;
      if (/(create|open|receive|approve|clock_in|login|adjust|enable)/.test(action))
        return "secondary" as const;
      return "outline" as const;
    },
  };
}
