import { useState } from "react";
import ActionDialog from "./ActionDialog";

const photos = [
  { src: "/gd-clube-campo.jpg", title: "Campo do GD Gémeos", description: "Vista geral do relvado e das bancadas" },
  { src: "/gd-clube-bancada.jpg", title: "Bancada do clube", description: "A bancada com o nome do Grupo Desportivo de Gémeos" },
  { src: "/gd-clube-baliza.jpg", title: "Baliza do campo", description: "Pormenor da baliza e da rede" },
];

export default function ClubPhotoGallery() {
  const [selected, setSelected] = useState<number | null>(null);
  const photo = selected === null ? null : photos[selected];
  return <section className="panel club-photo-gallery" aria-label="Fotografias do clube">
    <div className="panel-heading"><div><p className="eyebrow">Grupo Desportivo de Gémeos</p><h2>O nosso campo</h2></div></div>
    <div className="club-photo-grid">
      {photos.map((item, index) => <button type="button" className="club-photo-card" key={item.src} onClick={() => setSelected(index)} aria-label={`Ampliar fotografia: ${item.title}`}>
        <img src={item.src} alt={item.description} loading="lazy" />
        <span>{item.title}<span aria-hidden="true">↗</span></span>
      </button>)}
    </div>
    {photo && selected !== null && <ActionDialog label={photo.title} onClose={() => setSelected(null)}>
      <div className="club-photo-viewer">
        <h2>{photo.title}</h2>
        <img src={photo.src} alt={photo.description} />
        <div className="club-photo-controls">
          <button type="button" className="button button-secondary" onClick={() => setSelected((selected + photos.length - 1) % photos.length)}>Anterior</button>
          <span>{selected + 1} / {photos.length}</span>
          <button type="button" className="button button-secondary" onClick={() => setSelected((selected + 1) % photos.length)}>Seguinte</button>
        </div>
      </div>
    </ActionDialog>}
  </section>;
}
