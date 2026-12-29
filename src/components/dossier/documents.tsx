import * as React from "react";
import { groupRooms, roomSummary } from "@/lib/departures/rooms";
import { MEAL_TYPES } from "@/lib/form-options";
import { formatNumber } from "@/lib/utils";
import {
  allPassengers,
  dayDate,
  dmy,
  paxText,
  type DossierData,
  type DossierOrder,
} from "./types";

/** The private fields are only sent to those who prepare the contract. */
type Guide = DossierData["departure"]["guideAssignments"][number]["guide"] & {
  dateOfBirth?: string | null;
  idCardNumber?: string | null;
};

interface BodyProps {
  data: DossierData;
  guide?: Guide;
}

interface DocumentDef {
  key: string;
  label: string;
  note: string;
  landscape?: boolean;
  /** Shown on the screen only. */
  warning?: string;
  show?: (data: DossierData) => boolean;
  Body: React.ComponentType<BodyProps>;
}

const DOTS = "........................................";
const orDots = (value: string | null | undefined) => value || DOTS;
const n = (value: number | string | null) => (value === null ? "" : formatNumber(Number(value)));

const weekday = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`)
  );

const period = (data: DossierData) =>
  `${dmy(data.departure.departureDate)} - ${dmy(data.departure.returnDate)}`;

const route = (data: DossierData) => data.departure.tour.destinations.join(" - ");

const agentName = (data: DossierData) =>
  data.departure.bookings.find((b) => b.travelAgent)?.travelAgent?.companyName ?? "";

const leaders = (data: DossierData) =>
  allPassengers(data)
    .filter((p) => p.passenger.passengerType === "TOUR_LEADER")
    .map((p) => p.passenger.fullName)
    .join(", ");

const rooms = (data: DossierData) => groupRooms(allPassengers(data));

const meal = (data: DossierData, date: string, type: keyof typeof MEAL_TYPES) =>
  data.departure.serviceOrders.filter(
    (o) =>
      o.serviceCategory === "RESTAURANT" &&
      o.mealType === type &&
      o.serviceDateFrom.slice(0, 10) <= date &&
      o.serviceDateTo.slice(0, 10) >= date
  );

const flightsOn = (data: DossierData, date: string) =>
  data.departure.flightDetails.filter((f) => f.flightDatetime.slice(0, 10) === date);

const flightText = (f: DossierData["departure"]["flightDetails"][number]) =>
  `${f.airportCode}/${f.arrivalAirport ?? ""} ${f.flightNumber} ${f.flightDatetime.slice(11, 16)} ${
    f.arrivalTime ?? ""
  }`;

const hotels = (data: DossierData) =>
  data.departure.serviceOrders.filter((o) => o.serviceCategory === "HOTEL");

const orderName = (o: DossierOrder) =>
  o.serviceName ? `${o.supplier.name}: ${o.serviceName}` : o.supplier.name;

function Lines({ text }: { text: string }) {
  return <div className="whitespace-pre-line">{text}</div>;
}

function Letterhead({ data }: { data: DossierData }) {
  const c = data.company;
  return (
    <table className="plain mb-4">
      <tbody>
        <tr>
          <td className="w-1/2 text-center">
            <strong>{orDots(c.legalName)}</strong>
            {c.licenseNo && <div>GP LHQT: {c.licenseNo}</div>}
          </td>
          <td className="text-center">
            <strong>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</strong>
            <div>Độc lập - Tự do - Hạnh phúc</div>
            <div>-----------------------------</div>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

function Title({ children }: { children: React.ReactNode }) {
  return <h2 className="my-3 text-center text-lg font-bold">{children}</h2>;
}

function Signatures({ names }: { names: string[] }) {
  return (
    <table className="plain mt-6">
      <tbody>
        <tr>
          {names.map((name) => (
            <td key={name} className="h-28 text-center">
              <strong>{name}</strong>
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}

const DateLine = ({ data }: { data: DossierData }) => (
  <p className="my-3 text-right italic">
    {data.company.city || "................"}, ngày ...... tháng ...... năm 20......
  </p>
);

/** Group facts at the top of the sheets, in Vietnamese and Chinese. */
function GroupFacts({ data, guide }: BodyProps) {
  const d = data.departure;
  return (
    <table className="mb-3">
      <tbody>
        <tr>
          <td>
            CODE 團號: <strong>{d.code}</strong>
          </td>
          <td>Số lượng 人數: {paxText(data)}</td>
        </tr>
        <tr>
          <td>Lịch trình 行程: {route(data)}</td>
          <td>
            Thời gian 日期: {period(data)} ({data.dayCount} ngày)
          </td>
        </tr>
        <tr>
          <td colSpan={2}>
            HDV 導游: {guide?.fullName} {guide?.foreignName} {guide?.phone}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

function Restaurant({ order }: { order: DossierOrder }) {
  return (
    <div className="mb-1">
      <strong>{orderName(order)}</strong>
      {order.supplier.address && <div>Đ/c: {order.supplier.address}</div>}
      {order.supplier.phone && <div>Sđt: {order.supplier.phone}</div>}
      <div>
        <strong>{order.payer === "GUIDE" ? "HDV thanh toán" : "Công ty thanh toán"}</strong>
      </div>
      {order.notes && <Lines text={order.notes} />}
    </div>
  );
}

function TourSheet({ data }: BodyProps) {
  const d = data.departure;
  const summary = roomSummary(rooms(data));
  return (
    <>
      <Title>BẢNG ĐIỀU TOUR</Title>
      <table className="mb-3">
        <tbody>
          <tr>
            <td>Lịch trình: {route(data)}</td>
            <td>
              Code đoàn: <strong>{d.code}</strong>
            </td>
            <td>Số khách: {paxText(data)}</td>
          </tr>
          <tr>
            <td>
              Thời gian: {period(data)} ({data.dayCount} ngày)
            </td>
            <td>Phòng: {rooms(data).length} phòng</td>
            <td>
              HDV: {d.guideAssignments.map((a) => `${a.guide.fullName} - ${a.guide.phone}`).join("; ")}
            </td>
          </tr>
          <tr>
            <td>
              Nhà xe:{" "}
              {d.serviceOrders
                .filter((o) => o.serviceCategory === "TRANSPORT")
                .map((o) => o.supplier.name)
                .join(", ")}
            </td>
            <td>
              Lái xe:{" "}
              {d.vehicleAssignments
                .flatMap((a) => (a.driver ? [`${a.driver.fullName} - ${a.driver.phone}`] : []))
                .join("; ")}
            </td>
            <td>
              Xe:{" "}
              {[
                ...d.vehicleAssignments.map(
                  (a) => `${a.vehicle.plateNumber} (${a.vehicle.seatCapacity} chỗ)`
                ),
                ...d.serviceOrders.flatMap((o) =>
                  o.serviceCategory === "TRANSPORT" && o.serviceName ? [o.serviceName] : []
                ),
              ].join(", ")}
            </td>
          </tr>
        </tbody>
      </table>
      <table className="mb-3">
        <thead>
          <tr>
            <th>Ngày</th>
            <th>Khách sạn</th>
            <th>Thông tin khách sạn</th>
            <th>Mã code</th>
            <th>Hạng phòng</th>
          </tr>
        </thead>
        <tbody>
          {hotels(data).map((o) => (
            <tr key={o.id}>
              <td>
                {dmy(o.serviceDateFrom)} ({o.nights} đêm)
              </td>
              <td>{orderName(o)}</td>
              <td>{[o.supplier.address, o.supplier.phone].filter(Boolean).join(" - ")}</td>
              <td>{o.confirmationCode}</td>
              <td>{summary || `${Number(o.quantity)} phòng`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table>
        <thead>
          <tr>
            <th className="w-24">Ngày</th>
            <th>Lịch trình</th>
            <th className="w-1/4">Ăn trưa</th>
            <th className="w-1/4">Ăn tối</th>
          </tr>
        </thead>
        <tbody>
          {data.schedule.map((day, i) => {
            const date = dayDate(d.departureDate, i);
            const services = d.serviceOrders.filter(
              (o) =>
                !["HOTEL", "RESTAURANT", "TRANSPORT", "GUIDE", "FLIGHT"].includes(
                  o.serviceCategory
                ) && o.serviceDateFrom.slice(0, 10) === date
            );
            return (
              <tr key={i}>
                <td>
                  <strong>Ngày {i + 1}</strong>
                  <div>{dmy(date)}</div>
                  <div>({weekday(date, "vi-VN")})</div>
                </td>
                <td>
                  <strong>{day.title}</strong>
                  {flightsOn(data, date).map((f) => (
                    <div key={f.id}>
                      {f.direction === "ARRIVAL" ? "Đón bay" : "Tiễn bay"} {flightText(f)}
                    </div>
                  ))}
                  <Lines text={day.program} />
                  {services.map((o) => (
                    <div key={o.id}>
                      • {orderName(o)} (
                      {o.payer === "GUIDE" ? "HDV thanh toán" : "Công ty đã đặt"}
                      {o.confirmationCode ? `, mã ${o.confirmationCode}` : ""}
                      {o.supplier.phone ? `, ${o.supplier.phone}` : ""})
                      {o.notes ? ` ${o.notes}` : ""}
                    </div>
                  ))}
                </td>
                {(["LUNCH", "DINNER"] as const).map((type) => (
                  <td key={type}>
                    {meal(data, date, type).map((o) => (
                      <Restaurant key={o.id} order={o} />
                    ))}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {data.generalNotes && (
        <div className="print-avoid-break mt-3">
          <strong>Chú ý:</strong>
          <Lines text={data.generalNotes} />
        </div>
      )}
      <p className="mt-3">
        <strong>Mọi thắc mắc vui lòng liên hệ điều hành:</strong> {d.opsStaff?.fullName}{" "}
        {d.opsStaff?.phone}
      </p>
    </>
  );
}

function GuestList({ data }: BodyProps) {
  return (
    <>
      <Title>DANH SÁCH ĐOÀN {data.departure.code}</Title>
      <table>
        <thead>
          <tr>
            {["STT", "Họ tên", "Tên trên hộ chiếu", "Ngày sinh", "Giới tính", "Số giấy tờ", "Ghi chú"].map(
              (h) => (
                <th key={h}>{h}</th>
              )
            )}
          </tr>
        </thead>
        <tbody>
          {allPassengers(data).map((p, i) => (
            <tr key={p.id}>
              <td>{i + 1}</td>
              <td>{p.passenger.fullName}</td>
              <td>{p.passenger.passportName}</td>
              <td>{p.passenger.dateOfBirth && dmy(p.passenger.dateOfBirth)}</td>
              <td>{p.passenger.gender}</td>
              <td>{p.passenger.idCardOrPassport}</td>
              <td>
                {p.passenger.passengerType === "TOUR_LEADER" && "T/L "}
                {p.passenger.dietaryNotes}
              </td>
            </tr>
          ))}
          <tr>
            <td colSpan={7}>
              <strong>Tổng: {paxText(data)}</strong>
            </td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

function RoomingList({ data }: BodyProps) {
  const list = rooms(data);
  const people = new Map(allPassengers(data).map((p) => [p.passengerId, p.passenger]));
  const placed = new Set(list.flatMap((r) => r.passengerIds));
  const without = allPassengers(data).filter((p) => !placed.has(p.passengerId));
  let index = 0;
  return (
    <>
      <Title>DANH SÁCH CHIA PHÒNG {data.departure.code}</Title>
      <table>
        <thead>
          <tr>
            {["STT", "Loại phòng", "Họ tên", "Tên trên hộ chiếu", "Ngày sinh", "Giới tính", "Số giấy tờ"].map(
              (h) => (
                <th key={h}>{h}</th>
              )
            )}
          </tr>
        </thead>
        <tbody>
          {list.map((room, r) =>
            room.passengerIds.map((id, i) => {
              const p = people.get(id)!;
              return (
                <tr key={id}>
                  <td>{++index}</td>
                  {i === 0 && (
                    <td rowSpan={room.passengerIds.length}>
                      <strong>{room.label || `${room.roomType} (phòng ${r + 1})`}</strong>
                    </td>
                  )}
                  <td>{p.fullName}</td>
                  <td>{p.passportName}</td>
                  <td>{p.dateOfBirth && dmy(p.dateOfBirth)}</td>
                  <td>{p.gender}</td>
                  <td>{p.idCardOrPassport}</td>
                </tr>
              );
            })
          )}
          <tr>
            <td colSpan={7}>
              <strong>Tổng: {roomSummary(list)}</strong>
              {without.length > 0 &&
                `. Chưa xếp phòng: ${without.map((p) => p.passenger.fullName).join(", ")}`}
            </td>
          </tr>
        </tbody>
      </table>
    </>
  );
}

function WelcomeSign({ data }: BodyProps) {
  const arrival = data.departure.flightDetails.find((f) => f.direction === "ARRIVAL");
  const pax = data.departure.bookings.reduce((s, b) => s + b.totalPax, 0);
  return (
    <div className="flex min-h-[420px] flex-col items-center justify-center gap-8 text-center">
      <p className="text-8xl font-bold">
        {data.departure.businessLine === "INBOUND" ? "歡迎" : "KÍNH CHÀO"}
      </p>
      <p className="text-6xl font-bold">{agentName(data) || data.departure.code}</p>
      <p className="text-2xl">
        {data.departure.code} • {pax} PAX
        {arrival &&
          ` • ${arrival.flightNumber} • ${arrival.arrivalAirport} ${arrival.arrivalTime} • ${dmy(
            arrival.flightDatetime
          )}`}
      </p>
    </div>
  );
}

function MenuCheck({ data }: BodyProps) {
  const d = data.departure;
  const meals = data.schedule.flatMap((_, i) => {
    const date = dayDate(d.departureDate, i);
    return (["LUNCH", "DINNER"] as const).flatMap((type) =>
      meal(data, date, type).map((order) => ({ order, title: `${MEAL_TYPES[type]} ngày ${i + 1}` }))
    );
  });
  return (
    <>
      <Title>BẢNG KIỂM TRA THỰC ĐƠN {d.code}</Title>
      <p className="mb-2">Số khách: {paxText(data)}. HDV chụp ảnh và đối chiếu từng món.</p>
      <div className="grid grid-cols-2 gap-3">
        {meals.map(({ order, title }) => (
          <div key={order.id + title} className="print-avoid-break border border-black p-2">
            <strong>
              {order.supplier.name} • {title}
            </strong>
            <Lines text={order.menu || "(chưa có thực đơn)"} />
          </div>
        ))}
      </div>
    </>
  );
}

function TourOrder({ data, guide }: BodyProps) {
  return (
    <>
      <Letterhead data={data} />
      <Title>LỆNH ĐIỀU TOUR</Title>
      <p>
        <strong>Kính gửi:</strong> Các cơ quan ban ngành hữu quan.
      </p>
      <p className="mt-2">{orDots(data.company.legalName)} cử:</p>
      <p>
        Hướng dẫn viên: <strong>{orDots(guide?.fullName)}</strong> Mã thẻ:{" "}
        {orDots(guide?.licenseNumber)}
      </p>
      <p>
        Làm hướng dẫn cho đoàn khách du lịch có mã: <strong>{data.departure.code}</strong> (
        {paxText(data)} khách)
      </p>
      <p>
        Đi tuyến: {route(data)}, từ ngày {dmy(data.departure.departureDate)} đến ngày{" "}
        {dmy(data.departure.returnDate)}.
      </p>
      <p className="mt-2">
        Kính mong các cơ quan ban ngành hữu quan tạo điều kiện và giúp đỡ để hướng dẫn viên của công
        ty hoàn thành chương trình. Chúng tôi xin chân thành cảm ơn.
      </p>
      <DateLine data={data} />
      <Signatures
        names={["ĐIỀU HÀNH TOUR", data.company.representativeTitle.toUpperCase() || "GIÁM ĐỐC"]}
      />
    </>
  );
}

function Introduction({ data, guide }: BodyProps) {
  return (
    <>
      <Letterhead data={data} />
      <DateLine data={data} />
      <Title>GIẤY GIỚI THIỆU</Title>
      <p>{orDots(data.company.legalName)} trân trọng giới thiệu:</p>
      <p>
        Ông/Bà: <strong>{orDots(guide?.fullName)}</strong>
      </p>
      <p>Chức vụ: Hướng dẫn viên. Số thẻ HDV: {orDots(guide?.licenseNumber)}</p>
      <p>
        Được cử đến: {DOTS} từ ngày {dmy(data.departure.departureDate)} đến ngày{" "}
        {dmy(data.departure.returnDate)}
      </p>
      <p>
        Về việc: dẫn đoàn {data.departure.code} vào tham quan các điểm du lịch {route(data)} trong
        chương trình {data.dayCount} ngày {data.dayCount - 1} đêm.
      </p>
      <p>
        Đề nghị quý cơ quan tạo điều kiện để ông/bà {orDots(guide?.fullName)} hoàn thành tốt nhiệm vụ
        được giao.
      </p>
      <p>Giấy này có giá trị đến hết ngày: {dmy(data.departure.returnDate)}</p>
      <Signatures names={["Nơi nhận: như trên, lưu VT", "ĐẠI DIỆN CÔNG TY (ký, đóng dấu)"]} />
    </>
  );
}

function GuideContract({ data, guide }: BodyProps) {
  const c = data.company;
  const nationality = allPassengers(data).find((p) => p.passenger.nationality)?.passenger.nationality;
  return (
    <>
      <Letterhead data={data} />
      <Title>HỢP ĐỒNG HƯỚNG DẪN DU LỊCH</Title>
      <p className="text-center">Số: ............/HĐHDV</p>
      <p className="mt-2">
        Căn cứ Bộ luật Lao động số 45/2019/QH14; căn cứ Luật Du lịch số 09/2017/QH14 và các văn bản
        sửa đổi, bổ sung; căn cứ nhu cầu thực tế của hai bên.
      </p>
      <p>
        Hôm nay, ngày ...... tháng ...... năm 20......, tại {orDots(c.address)}, chúng tôi gồm:
      </p>
      <p className="mt-2">
        <strong>Bên A: {orDots(c.legalName)}</strong>
      </p>
      <p>
        Đại diện: {orDots(c.representative)} Chức vụ: {orDots(c.representativeTitle)}
      </p>
      <p>Địa chỉ: {orDots(c.address)}</p>
      <p>
        MST: {orDots(c.taxCode)} Điện thoại: {orDots(c.phone)}
      </p>
      <p className="mt-2">
        <strong>Bên B: {orDots(guide?.fullName)}</strong>
      </p>
      <p>
        Ngày sinh: {guide?.dateOfBirth ? dmy(guide.dateOfBirth) : DOTS} Số CCCD:{" "}
        {orDots(guide?.idCardNumber)}
      </p>
      <p>
        Số thẻ hướng dẫn viên: {orDots(guide?.licenseNumber)} Có giá trị đến:{" "}
        {guide?.licenseExpiry ? dmy(guide.licenseExpiry) : DOTS}
      </p>
      <h3 className="mt-3 font-bold">Điều 1. Nội dung công việc</h3>
      <p>
        Bên A thuê Bên B hướng dẫn đoàn <strong>{data.departure.code}</strong>, quốc tịch khách:{" "}
        {orDots(nationality)}, {paxText(data)} khách, từ ngày {dmy(data.departure.departureDate)} đến
        ngày {dmy(data.departure.returnDate)}. Thù lao: {DOTS}
      </p>
      <p>
        Bên A cung cấp đầy đủ thông tin về khách, tuyến điểm và dịch vụ, báo kịp thời khi có thay đổi
        hoặc hủy đoàn. Bên B hướng dẫn đúng và đủ chương trình đã nhận bàn giao, không tự ý thêm, bớt
        hoặc thay đổi điểm tham quan, nhà hàng, khách sạn khi Bên A chưa đồng ý.
      </p>
      <h3 className="mt-3 font-bold">Điều 2. Trách nhiệm của Bên B</h3>
      <p>1. Chi trả các chi phí của đoàn theo bảng điều tour và quyết toán kèm chứng từ sau tour.</p>
      <p>
        2. Phối hợp với lái xe bảo quản hành lý, nhắc khách giữ an ninh, an toàn trên tàu, xe và tại
        các điểm du lịch.
      </p>
      <p>3. Tuân thủ pháp luật về du lịch và quy định dành cho hướng dẫn viên.</p>
      <p>4. Không tự ý đưa khách đi mua sắm khi chưa được công ty cho phép.</p>
      <h3 className="mt-3 font-bold">Điều 3. Cam kết chung</h3>
      <p>
        Hai bên thực hiện đúng hợp đồng. Tranh chấp không tự thỏa thuận được sẽ do tòa án có thẩm
        quyền giải quyết. Hợp đồng lập thành 2 bản có giá trị như nhau, mỗi bên giữ 1 bản.
      </p>
      <Signatures names={["ĐẠI DIỆN BÊN A", "BÊN B"]} />
    </>
  );
}

function Diary({ data, guide }: BodyProps) {
  return (
    <>
      <Title>NHẬT KÝ TOUR</Title>
      <p>
        Code đoàn: <strong>{data.departure.code}</strong> • Thời gian: {period(data)}
      </p>
      <p className="mb-3">
        Hướng dẫn: {orDots(guide?.fullName)} • Số khách: {paxText(data)} • Số phòng:{" "}
        {rooms(data).length}
      </p>
      <table>
        <tbody>
          {data.schedule.map((day, i) => (
            <tr key={i}>
              <td className="h-28 w-32">
                <strong>Ngày {i + 1}</strong>
                <div>{dmy(dayDate(data.departure.departureDate, i))}</div>
                <div>{day.title}</div>
              </td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>
      <DateLine data={data} />
    </>
  );
}

const SURVEY: Array<[string, string[]]> = [
  ["旅行社", ["行程安排", "服務態度"]],
  ["領隊", ["危機處理", "服務態度"]],
  ["導遊", ["導遊知識", "服務態度"]],
  ["司機", ["車況", "服務態度"]],
  ["飯店", ["房間品質", "服務態度"]],
  ["餐廳", ["餐廳安排", "菜單品質"]],
];

function Survey({ data, guide }: BodyProps) {
  return (
    <>
      <Title>團體旅客意見表</Title>
      <table className="mb-3">
        <tbody>
          <tr>
            <td>團號: {data.departure.code}</td>
            <td>人數: {paxText(data)}</td>
          </tr>
          <tr>
            <td>接團日期: {dmy(data.departure.departureDate)}</td>
            <td>結束日期: {dmy(data.departure.returnDate)}</td>
          </tr>
          <tr>
            <td>導遊姓名: {guide?.foreignName || guide?.fullName}</td>
            <td>代表姓名:</td>
          </tr>
        </tbody>
      </table>
      <p className="mb-2">
        感謝您參加本次行程。為了瞭解旅遊品質，懇請您填寫本表，作為我們日後改進的方向。敬祝旅途愉快！
      </p>
      <table>
        <thead>
          <tr>
            <th colSpan={2}>項目</th>
            {["非常滿意", "滿意", "一般", "不滿意", "非常不滿意"].map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {SURVEY.flatMap(([group, items]) =>
            items.map((item, i) => (
              <tr key={group + item}>
                {i === 0 && <td rowSpan={items.length}>{group}</td>}
                <td>{item}</td>
                {[1, 2, 3, 4, 5].map((c) => (
                  <td key={c} />
                ))}
              </tr>
            ))
          )}
          <tr>
            <td className="h-32">其他意見</td>
            <td colSpan={6} />
          </tr>
        </tbody>
      </table>
      <p className="mt-6">旅客簽署: {DOTS} 日期: {DOTS}</p>
    </>
  );
}

function ChangeConsent({ data }: BodyProps) {
  return (
    <>
      <Title>旅遊行程變更同意書</Title>
      <table>
        <tbody>
          <tr>
            <td>團號: {data.departure.code}</td>
            <td>團名: {agentName(data)}</td>
          </tr>
          <tr>
            <td>領隊: {leaders(data)}</td>
            <td>人數: {paxText(data)}</td>
          </tr>
          <tr>
            <td colSpan={2}>旅遊日期: {period(data)}</td>
          </tr>
          <tr>
            <td colSpan={2} className="h-40">
              變更原因:
            </td>
          </tr>
          <tr>
            <td colSpan={2} className="h-40">
              變更內容:
            </td>
          </tr>
        </tbody>
      </table>
      <p className="my-3">*以上變更，經領隊與全體團員自由同意後成立。*</p>
      <p>團員簽署:</p>
      <div className="h-48" />
    </>
  );
}

const zhMeal = (orders: DossierOrder[]) => orders.map((o) => orderName(o)).join(", ");

/** Program and terms for the agent. It has no prices. */
function AgentContract({ data, guide }: BodyProps) {
  const d = data.departure;
  const roomText = roomSummary(rooms(data));
  return (
    <>
      <Title>越南 LOCAL 團體合約書</Title>
      <table className="mb-3">
        <tbody>
          <tr>
            <td>
              團號: <strong>{d.code}</strong>
            </td>
            <td>訂團公司: {agentName(data)}</td>
          </tr>
          <tr>
            <td>
              航班:
              {d.flightDetails.map((f) => (
                <div key={f.id}>
                  {f.flightDatetime.slice(5, 10).replace("-", "/")} {flightText(f)}
                </div>
              ))}
            </td>
            <td>
              總人數: {paxText(data)}
              <div>領隊: {leaders(data)}</div>
              <div>
                導遊: {guide?.foreignName || guide?.fullName} {guide?.phone}
              </div>
              <div>
                用車:{" "}
                {d.vehicleAssignments.length > 0
                  ? d.vehicleAssignments.map((a) => `${a.vehicle.seatCapacity} 座`).join(", ")
                  : d.serviceOrders
                      .filter((o) => o.serviceCategory === "TRANSPORT")
                      .map((o) => o.serviceName)
                      .join(", ")}
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      <table className="mb-3">
        <thead>
          <tr>
            <th>日期</th>
            <th>住宿飯店</th>
            <th>房型</th>
            <th>電話</th>
          </tr>
        </thead>
        <tbody>
          {hotels(data).map((o) => (
            <tr key={o.id}>
              <td>
                {dmy(o.serviceDateFrom).slice(0, 5)} ({o.nights} 晚)
              </td>
              <td>{orderName(o)}</td>
              <td>{roomText}</td>
              <td>{o.supplier.phone}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="mb-3">
        <thead>
          <tr>
            <th className="w-24">日期</th>
            <th>行程景點</th>
            <th className="w-1/3">用餐安排</th>
          </tr>
        </thead>
        <tbody>
          {data.schedule.map((day, i) => {
            const date = dayDate(d.departureDate, i);
            return (
              <tr key={i}>
                <td>
                  <strong>第{i + 1}天</strong>
                  <div>{date.slice(5).replace("-", "/")}</div>
                  <div>{weekday(date, "zh-TW")}</div>
                </td>
                <td>
                  <strong>{day.titleZh || day.title}</strong>
                  <Lines text={day.programZh || day.program} />
                </td>
                <td>
                  <div>B: {i === 0 ? "XXX" : zhMeal(meal(data, date, "BREAKFAST")) || "飯店內自助餐"}</div>
                  <div>L: {zhMeal(meal(data, date, "LUNCH")) || "XXX"}</div>
                  <div>D: {zhMeal(meal(data, date, "DINNER")) || "XXX"}</div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <table className="mb-3">
        <tbody>
          <tr>
            <td className="w-24">含</td>
            <td>
              <Lines text={d.tour.inclusions ?? ""} />
            </td>
          </tr>
          <tr>
            <td>不含</td>
            <td>
              <Lines text={d.tour.exclusions ?? ""} />
            </td>
          </tr>
          <tr>
            <td>備註</td>
            <td>
              <Lines text={data.company.agentTerms} />
            </td>
          </tr>
          <tr>
            <td>外站聯絡人</td>
            <td>{data.company.agentContact}</td>
          </tr>
        </tbody>
      </table>
      <Signatures names={["訂團公司簽章", "外站確認章"]} />
    </>
  );
}

function SettlementSheet({ data, guide }: BodyProps) {
  const s = data.settlement;
  if (!s) return null;
  const g = s.guide;
  return (
    <>
      <Title>TẠM ỨNG - THANH TOÁN - QUYẾT TOÁN ĐOÀN</Title>
      <GroupFacts data={data} guide={guide} />
      <table>
        <thead>
          <tr>
            <th>NỘI DUNG 項目</th>
            <th>SL 數量</th>
            <th>ĐƠN GIÁ 單價</th>
            <th>TẠM ỨNG 預支</th>
            <th>HDV THỰC CHI 實際支付</th>
            <th>QUYẾT TOÁN ĐOÀN</th>
          </tr>
        </thead>
        <tbody>
          {s.sections.map((section, i) => (
            <React.Fragment key={section.key}>
              <tr>
                <th colSpan={3}>
                  {["I", "II", "III", "IV", "V"][i]}. {section.label.toUpperCase()} {section.labelZh}
                </th>
                <th className="num">{n(section.guidePlannedVnd)}</th>
                <th className="num">{n(section.guideActualVnd)}</th>
                <th className="num">{n(section.actualVnd)}</th>
              </tr>
              {section.lines
                .filter((l) => !l.isBudget)
                .map((l) => (
                  <tr key={l.key}>
                    <td>{l.name}</td>
                    <td className="num">
                      {l.quantity}
                      {l.nights && l.nights > 1 ? ` x ${l.nights} đêm` : ""}
                    </td>
                    <td className="num">{n(l.unitCostVnd)}</td>
                    <td className="num">{l.paidByGuide ? n(l.plannedVnd) : "CTTT"}</td>
                    <td className="num">{l.paidByGuide ? n(l.actualVnd) : "CTTT"}</td>
                    <td className="num">{l.actualVnd === null ? "chưa nhập" : n(l.actualVnd)}</td>
                  </tr>
                ))}
            </React.Fragment>
          ))}
          <tr>
            <th colSpan={3}>VI. TỔNG CHI PHÍ 合計</th>
            <th className="num">{n(g.plannedVnd)}</th>
            <th className="num">{n(g.spentVnd)}</th>
            <th className="num">{n(s.actualCostVnd)}</th>
          </tr>
          {s.revenueVnd !== null && (
            <>
              <SumRow label="VII. TỔNG DOANH THU 總營收" value={s.revenueVnd} strong />
              <SumRow label="Đoàn 團體" value={s.tourRevenueVnd} />
              <SumRow label="Thu khác (tip, phí đầu khách, visa)" value={s.otherIncomeVnd} />
              <SumRow label="VIII. LỢI NHUẬN GỘP 毛利" value={s.grossProfitVnd} strong />
              <SumRow label={`IX. CHIA ĐỐI TÁC ${s.partnerSharePercent}%`} value={s.partnerShareVnd} />
              <SumRow label="X. LỢI NHUẬN RÒNG 淨利" value={s.netProfitVnd} strong />
            </>
          )}
          <tr>
            <th colSpan={6}>XI. HOÀN ỨNG 報銷</th>
          </tr>
          <SumRow label="Số tạm ứng 預支金額 (1)" value={g.advancedVnd} />
          <SumRow label="HDV đã thu hộ 導遊代收 (2)" value={g.collectedVnd} />
          <SumRow label="HDV đã chi hộ 導遊代付 (3)" value={g.spentVnd} />
          <SumRow
            label="Công ty trả HDV 公司支付導遊 (3)-(2)-(1)"
            value={Math.max(0, -g.balanceVnd)}
            strong
          />
          <SumRow label="HDV hoàn lại công ty 導遊退回公司" value={Math.max(0, g.balanceVnd)} strong />
        </tbody>
      </table>
      <Signatures names={["Hướng dẫn viên", "Kế toán", "Người nhận tiền", "Giám đốc"]} />
    </>
  );
}

function SumRow({ label, value, strong }: { label: string; value: number | null; strong?: boolean }) {
  return (
    <tr className={strong ? "font-bold" : ""}>
      <td colSpan={5}>{label}</td>
      <td className="num">{n(value)}</td>
    </tr>
  );
}

function InvoiceList({ data, guide }: BodyProps) {
  const total = (key: "netAmountVnd" | "vatAmountVnd" | "totalVnd") =>
    data.invoices.reduce((s, i) => s + Number(i[key]), 0);
  return (
    <>
      <Title>BẢNG KÊ NHẬN HÓA ĐƠN ĐẦU VÀO</Title>
      <GroupFacts data={data} guide={guide} />
      <table>
        <thead>
          <tr>
            {["STT", "Nội dung", "Tên công ty trên hóa đơn", "MST", "Ngày", "Số HĐ", "Trước VAT", "Thuế VAT", "Thành tiền", "Ghi chú"].map(
              (h) => (
                <th key={h}>{h}</th>
              )
            )}
          </tr>
        </thead>
        <tbody>
          {data.invoices.map((i, index) => (
            <tr key={i.id}>
              <td>{index + 1}</td>
              <td>{i.description}</td>
              <td>{i.sellerName}</td>
              <td>{i.sellerTaxCode}</td>
              <td>{dmy(i.invoiceDate)}</td>
              <td>{i.invoiceNo}</td>
              <td className="num">{n(i.netAmountVnd)}</td>
              <td className="num">{n(i.vatAmountVnd)}</td>
              <td className="num">{n(i.totalVnd)}</td>
              <td>{i.notes}</td>
            </tr>
          ))}
          <tr>
            <th colSpan={6}>TỔNG CỘNG</th>
            <th className="num">{n(total("netAmountVnd"))}</th>
            <th className="num">{n(total("vatAmountVnd"))}</th>
            <th className="num">{n(total("totalVnd"))}</th>
            <th />
          </tr>
        </tbody>
      </table>
      <Signatures names={["Hướng dẫn viên", "Kế toán", "Giám đốc"]} />
    </>
  );
}

const inbound = (data: DossierData) => data.departure.businessLine === "INBOUND";
const showsMoney = (data: DossierData) => Boolean(data.settlement);

export const DOCUMENTS: DocumentDef[] = [
  { key: "sheet", label: "Bảng điều tour", note: "Khách sạn, lịch trình, bữa ăn, lưu ý cho HDV", landscape: true, Body: TourSheet },
  { key: "guests", label: "Danh sách khách", note: "Tên, ngày sinh, giấy tờ", Body: GuestList },
  { key: "rooms", label: "Danh sách chia phòng", note: "Gửi khách sạn", Body: RoomingList },
  { key: "sign", label: "Biển đón đoàn", note: "Cầm ở sân bay", landscape: true, Body: WelcomeSign },
  { key: "menu", label: "Bảng kiểm tra thực đơn", note: "HDV đối chiếu với nhà hàng", Body: MenuCheck },
  { key: "order", label: "Lệnh điều tour", note: "HDV mang theo đoàn", Body: TourOrder },
  { key: "intro", label: "Giấy giới thiệu", note: "Cho điểm tham quan", Body: Introduction },
  {
    key: "contract",
    label: "Hợp đồng hướng dẫn viên",
    note: "Điền sẵn từ hồ sơ HDV và đoàn",
    warning: "Mẫu đã đổi sang luật hiện hành nhưng chưa có luật sư xem. Hãy nhờ người phụ trách pháp lý duyệt.",
    show: (data) => data.actions.edit || showsMoney(data),
    Body: GuideContract,
  },
  { key: "diary", label: "Nhật ký tour", note: "HDV ghi tay mỗi ngày", Body: Diary },
  { key: "survey", label: "旅客意見表 (Phiếu ý kiến khách)", note: "Tiếng Trung", show: inbound, Body: Survey },
  { key: "consent", label: "行程變更同意書 (Đồng ý đổi lịch trình)", note: "Tiếng Trung", show: inbound, Body: ChangeConsent },
  { key: "agent", label: "團體合約書 (Hợp đồng đoàn cho đại lý)", note: "Lịch trình, khách sạn, bữa ăn, điều khoản", show: inbound, Body: AgentContract },
  { key: "settlement", label: "Bảng quyết toán đoàn", note: "Tạm ứng, thực chi, lợi nhuận, hoàn ứng", landscape: true, show: showsMoney, Body: SettlementSheet },
  { key: "invoices", label: "Bảng kê hóa đơn đầu vào", note: "Trước thuế, VAT, thành tiền", landscape: true, show: showsMoney, Body: InvoiceList },
];
