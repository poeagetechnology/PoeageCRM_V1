import html2canvas from "html2canvas";
import jsPDF from "jspdf";

export async function downloadElementAsPdf(
  elementId: string,
  fileName: string,
  orientation: "portrait" | "landscape" = "portrait",
) {
  const element = document.getElementById(elementId);
  if (!element) throw new Error("The document preview could not be found.");

  const canvas = await html2canvas(element, {
    scale: 2,
    useCORS: true,
    backgroundColor: "#ffffff",
    logging: false,
  });
  const image = canvas.toDataURL("image/jpeg", 0.98);
  const pdf = new jsPDF({
    orientation,
    unit: "mm",
    format: "a4",
  });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const availableWidth = pageWidth - margin * 2;
  const availableHeight = pageHeight - margin * 2;
  const scale = Math.min(availableWidth / canvas.width, availableHeight / canvas.height);
  const width = canvas.width * scale;
  const height = canvas.height * scale;

  pdf.addImage(
    image,
    "JPEG",
    (pageWidth - width) / 2,
    (pageHeight - height) / 2,
    width,
    height,
  );
  pdf.save(fileName);
}
