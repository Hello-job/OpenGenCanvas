export const modelParameterMessages = {
  allowedChoices: (field: string) => `${field}允许选项`,
  allowChoice: (field: string, choice: string) => `允许 ${field} ${choice}`,
  defaultValue: '默认值',
  fieldDefault: (field: string) => `${field}默认值`,
  invalidChoices: '请选择允许的默认值，至少保留一个选项',
  minimum: '最小值',
  fieldMinimum: (field: string) => `${field}最小值`,
  maximum: '最大值',
  fieldMaximum: (field: string) => `${field}最大值`,
}
