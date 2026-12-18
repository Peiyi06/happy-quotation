import styles from "./ItineraryExport.module.css";

const text=(value:unknown)=>String(value??"").trim();

type ExportHotel={
  id?:string;
  name?:string;
  cityArea?:string;
  starRating?:string;
  stayNights?:string|number;
  roomSize?:string|number;
  openingYear?:string|number;
  renovationYear?:string|number;
  nearbyNotes?:string;
  images?:{path?:string;url?:string}[];
};

const roomSizeLabel=(value:unknown)=>{
  const size=text(value);
  if(!size) return "";
  return /(?:m²|m2|㎡|sqm|sq\.?\s*m\.?|平方米|平方公尺)/i.test(size)?size:size+" m²";
};

export default function HotelExportSection({hotels}:{hotels:ExportHotel[]}){
  if(!hotels.length) return null;
  return <section className={styles.hotelSection}>
    <div data-preview-block="hotel-title" data-keep-next="true" data-preview-new-page="true" className={styles.sectionTitle}>
      <span>H</span>
      <div><h2>Hotel Introduction</h2><p>酒店介绍</p></div>
    </div>

    <div className={styles.hotelList}>
      {hotels.map((hotel,index)=>{
        // The export is a snapshot of the saved itinerary, not of the live Hotel Library.
        const images=(Array.isArray(hotel.images)?hotel.images:[]).filter(img=>text(img?.url));
        const facts=[
          ["cityArea","City / Area","城市 / 地区",text(hotel.cityArea)],
          ["starRating","Star Rating","酒店星级",text(hotel.starRating)],
          ["stayNights","Stay Nights","入住晚数",text(hotel.stayNights)],
          ["roomSize","Room Size","房间面积",roomSizeLabel(hotel.roomSize)],
          ["openingYear","Opening Year","开业年份",text(hotel.openingYear)],
          ["renovationYear","Renovation Year","装修年份",text(hotel.renovationYear)],
        ].filter(([, , , value])=>value!=="");

        return <article data-preview-block="hotel" className={styles.hotelCard} key={hotel.id||index}>
          <header>
            <div>
              <small>HOTEL {String(index+1).padStart(2,"0")}</small>
              <h3>{text(hotel.name)||"Hotel"}</h3>
            </div>
          </header>

          {facts.length>0&&<dl className={styles.hotelFacts}>
            {facts.map(([field,label,zh,value])=><div key={field} data-hotel-field={field}>
              <dt>{label} / {zh}</dt>
              <dd>{value}</dd>
            </div>)}
          </dl>}

          {text(hotel.nearbyNotes)&&<div className={styles.hotelLocation}>
            <strong>Nearby / Location Notes · 周边及位置说明</strong>
            <p className={styles.hotelNote}>{text(hotel.nearbyNotes)}</p>
          </div>}

          {images.length>0&&<div className={styles.hotelImages}>
            {images.map((img,ii)=><div className={styles.hotelImage} key={(img.path||img.url)+"-"+ii}>
              <img src={img.url} alt={text(hotel.name)||"Hotel"}/>
            </div>)}
          </div>}
        </article>;
      })}
    </div>
  </section>;
}
