export const recordTypes = ["MEDICAL", "ACADEMIC", "LEGAL", "FINANCE"] as const;
export type RecordType = typeof recordTypes[number];
export type Metadata = Record<string, string>;
export const metadataFields: Record<RecordType, { key: string; label: string; type?: string }[]> = {
  MEDICAL: [{ key: "title", label: "Tiêu đề" }, { key: "facility", label: "Cơ sở y tế" }, { key: "visitDate", label: "Ngày khám", type: "date" }],
  ACADEMIC: [{ key: "title", label: "Tiêu đề" }, { key: "school", label: "Trường" }, { key: "issueDate", label: "Ngày cấp", type: "date" }],
  LEGAL: [{ key: "title", label: "Tiêu đề" }, { key: "contractNo", label: "Số hợp đồng" }, { key: "parties", label: "Các bên" }, { key: "signDate", label: "Ngày ký", type: "date" }],
  FINANCE: [{ key: "title", label: "Tiêu đề" }, { key: "company", label: "Công ty" }, { key: "fiscalYear", label: "Năm tài chính", type: "number" }],
};
export function validateMetadata(type: RecordType, value: Metadata): string[] {
  return metadataFields[type].filter(({ key }) => !String(value[key] ?? "").trim()).map(({ key }) => `${key} là bắt buộc`);
}
