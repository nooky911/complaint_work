/* Заголовки для полей */
export const REPAIR_FIELDS_LABELS = {
  fault_date: "Дата акта осмотра",
  train_model: "Модель поезда",
  train_number: "Номер поезда",
  wagon: "Вагон",
  locomotive_model: "Модель локомотива",
  locomotive_number: "Номер локомотива",
  section: "Секция",
  milage: "Пробег",
  fault_discovered: "Выявлено при",
  regional_center: "Региональный центр",
  serial_number: "Зав. номер",
  equipment_serial_number: "Зав. номер оборудования",
  component_serial_number: "Зав. номер компонента",
  element_serial_number: "Зав. номер элемента",
  manufacture_date: "Дата изготовления",
  quantity: "Кол-во",
  malfunction: "Неисправность",
  note: "Примечание",
  component: "Компонент",
  element: "Элемент",
  new_component: "Установленный компонент",
  new_element: "Установленный элемент",
  repair_type: "Тип ремонта",
  performed_by: "Кем устранялась неисправность",
  equipment_owner: "Владелец оборудования",
  destination: "Демонтированное оборудование подлежит",
  summary: "Краткое содержание",
  status: "Статус",
  supplier: "Поставщик",
  // Поля для ТТН
  ttn_replacement_number: "№ Документа",
  ttn_replacement_date: "Дата получения",
  ttn_from_rc_number: "№ Документа",
  ttn_from_rc_date: "Дата получения",
  ttn_to_supplier_number: "№ Документа",
  ttn_to_supplier_provider: "Перевозчик/Действие",
  ttn_from_supplier_number: "№ Документа",
  ttn_from_supplier_date: "Дата получения",
  ttn_from_supplier_provider: "Перевозчик/Действие",
};

export const BLOCK_TITLES = {
  train_block: "Поезд и место",
  locomotive_block: "Локомотив и место",
  equipment_block: "Неисправное оборудование",
  repair_block: "Выполненный ремонт",
  status_info: "Статус и ответственность",
  documents: "Рекламационная работа",
  primary_docs: "Первичная документация",
  warranty_notification: "Уведомление",
  warranty_re_notification: "Повторное уведомление",
  warranty_supplier_response: "Ответ поставщика",
  warranty_claim_act_avr: "Рекламационный акт / АВР",
  warranty_research_act: "Акт исследования",
  ttn_replacement: "Документ о замене (восполнении)",
  ttn_from_rc: "Документ об отгрузке с РЦ",
  ttn_to_supplier: "Документ об отгрузке Поставщику",
  ttn_from_supplier: "Документ о возврате от Поставщика",
};

// Подписи компонентов
export const SHARED_LABELS = {
  defects: "Неисправности",
  unavailable: "Пока недоступно",
  general: "ОСНОВНЫЕ ДАННЫЕ",
  warranty: "РЕКЛАМАЦИЯ",
  movement: "ПЕРЕДВИЖЕНИЕ",
  train_type: "Тип поезда",
  equipment: "Оборудование",
  factory_number: "Зав. номер",
  electric_train_number: "Номер поезда",
  equipment_type: "Тип оборудования",
};

export const CASE_NOTES_LABELS = {
  deleteHistoryNotice: "Запись также будет удалена из истории случая.",
  task: "Задача",
  reminder: "Напоминание",
  review: "На проверке",
  sendBack: "На доработку",
  rework: "Доработка",
  accept: "Принято",
  completionResult: "Результат выполнения",
  reply: "Ответ",
  deadline: "Срок исполнения",
  reminderDate: "Дата напоминания",
  taskText: "Что нужно сделать",
  reminderText: "Что напомнить",
  assignee: "Исполнитель",
  assignees: "Исполнители",
  takeControl: "На контроль",
};

export const ACTION_LABELS = {
  collapse: "Свернуть",
  expand: "Раскрыть",
  confirmDelete: "Да, удалить",
  cancel: "Отмена",
  back: "Назад",
  save: "Сохранить",
  retry: "Повторить",
  close: "Закрыть",
  edit: "Редактировать",
  select: "Выбрать",
  create: "Создать",
  apply: "Применить",
  reset: "Сбросить",
  delete: "Удалить",
  addMore: "Добавить еще",
  downloadFile: "Скачать файл",
  deleteCase: "Удалить случай",
  linkCase: "Связать со случаем",
  resetFilters: "Сбросить фильтры",
};

export const NAVIGATION_LABELS = {
  backToTop: "Наверх",
  profile: "Личный кабинет",
  passports: "Паспорта",
  stock: "Склад",
  previousPage: "Предыдущая страница",
  nextPage: "Следующая страница",
};

export const SEARCH_LABELS = {
  organization: "Поиск по ФИО, логину, должности и подразделению",
  all: "Все",
  allNumbers: "Все номера",
  allOptions: "Все варианты",
  allCarriers: "Все перевозчики",
  empty: "Ничего не найдено",
  noCases: "Случаи не найдены",
  zeroCases: "Нет случаев",
  resetCaseNumber: "Сбросить поиск по номеру",
};

export const DOCUMENT_LABELS = {
  shipmentDate: "Дата отгрузки",
  upload: "Добавление документа",
  uploading: "Загрузка файлов...",
  alreadyAttached: "Уже прикреплено",
  researchStatus: "Статус по результатам исследования",
  researchReason: "Причина",
  notificationNumberDate: "№ и дата ув-ия",
};

export const PROFILE_FIELDS_LABELS = {
  photo: "Фото профиля",
  position: "Должность",
  department: "Подразделение",
  phone: "Рабочий телефон",
  direction: "Направление",
  login: "Логин",
};

export const PASSPORT_LABELS = {
  edit: "Исправить паспорт",
  collapseAll: "Свернуть весь паспорт",
  expandAll: "Раскрыть весь паспорт",
  positionsLoadError: "Не удалось загрузить паспортные позиции",
  selectSerialNumbers: "Выберите заводские номера",
  compositionChanged:
    "Состав паспорта изменился. Выберите актуальный тип и экземпляр.",
  selectiveImport: "Выборочная загрузка",
  modelsLoadError: "Не удалось загрузить модели",
};

export const NOTICE_LABELS = {
  close: "Закрыть уведомление",
  notifications: "Уведомления",
  newNotification: "У Вас новое уведомление",
};

export const STOCK_FIELDS_LABELS = {
  date: "Дата",
  status: "Статус",
  creator: "Создал",
  changedAt: "Дата изменения",
  unit: "Ед. изм.",
  nominalNumber: "Номин. №",
  equipmentNumber: "№ оборудования",
  quantity: "Количество",
  senderWarehouse: "Склад отправитель",
  recipient: "Получатель",
  createdAt: "Создан",
};

export const CASE_VIEW_LABELS = {
  case: "Случай",
  caseNumber: "№ случая",
  locomotive: "Локомотив",
  electricTrain: "Электропоезд",
  serialNumberShort: "Зав. №",
  serialNumberWithDate: "Зав. № (дата изг-ия)",
  responsible: "Ответственный",
  notes: "Задачи",
  system: "Система",
  newCase: "Новый",
  controlled: "На контроле",
  overdueOnly: "Только просроченные",
  regionalCenterShort: "РЦ",
};

export const FORM_HINT_LABELS = {
  selectVehicleNumber: "Выберите номер или найдите его",
  selectModelFirst: "Сначала выберите модель",
  selectEmployees: "Выберите сотрудников",
  minTwoCharacters: "Введите минимум 2 символа",
};

export const FEEDBACK_LABELS = {
  loading: "Загрузка…",
  updating: "Обновление…",
  saving: "Сохранение…",
  waitForFiles: "Дождитесь завершения загрузки файлов",
  loadRetry: "Ошибка загрузки. Повторить",
};
