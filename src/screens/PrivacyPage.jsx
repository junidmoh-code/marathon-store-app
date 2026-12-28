// ─── THE PRIVACY POLICY (/privacy, and inside the app: components/PrivacyLink.jsx) ──
// It says only what the app and its server code do. Each sentence was checked against the code on 26 December 2026; the
// list with file and line is in the job's report. Change it when the code changes. Company and contact are those on
// Signal Studio's public Google Play page, 26 December 2026. <Gap> = only the owner knows: how long records are kept. Not ready to publish while it is left.
const Gap = ({ children }) => <mark data-gap="" style={{ background: "#ffe08a", color: "#3b2a00", padding: "1px 6px", borderRadius: 6 }}>[To be filled in: {children}]</mark>;
const H = { fontSize: "1.1rem", fontWeight: 700, color: "#111", margin: "0 0 .5rem" }, T = { color: "#444", lineHeight: 1.7, margin: "0 0 .6rem" };
const Part = ({ title, children }) => <section style={{ marginBottom: "1.8rem" }}><h2 style={H}>{title}</h2>{children}</section>;
const P = ({ children }) => <p style={T}>{children}</p>;
const List = ({ children }) => <ul style={{ margin: "0 0 .6rem", paddingLeft: "1.2rem" }}>{children}</ul>;
const Li = ({ children }) => <li style={{ ...T, margin: "0 0 .35rem" }}>{children}</li>;

export default function PrivacyPage() {
  return (
    <div className="sky-policy" style={{ minHeight: "100vh", color: "#111" }}>
      <div style={{ padding: "1.25rem 1.5rem" }}><span style={{ fontSize: "1.2rem", fontWeight: 600 }}>Marathon Club</span></div>
      <div style={{ maxWidth: 680, margin: "0 auto", padding: "2.5rem 1.5rem" }}>
        <h1 style={{ fontSize: "1.9rem", margin: "0 0 .4rem" }}>Privacy policy</h1>
        <P>For the customers of the Marathon Club shops and the staff who use the Marathon staff app (Marathon Sky). Last updated: 26 December 2026.</P>

        <Part title="1. Who is responsible">
          <P>JUNID TRADING (PTY) LTD, 15 Sandown Rd, North Beach, Durban 4001, South Africa.</P>
          <P>Questions about privacy, or a request to see, correct or remove your details: <a href="mailto:junidmoh@gmail.com" style={{ color: "inherit" }}>junidmoh@gmail.com</a></P>
        </Part>

        <Part title="2. What we keep about customers">
          <List>
            <Li>Your name and phone number, a customer code, the dates of your first and last order, how many orders you have placed, and whether you agreed to offers.</Li>
            <Li>Your orders, laybys, returns and store credit: what, which size, which shop, when and how much.</Li>
            <Li>For an order from our online shop: your contact details and delivery address.</Li>
            <Li>Payments: photos of card machine slips, with the card number partly hidden, the amount, the time and the bank's reference numbers. For a bank transfer: the payer's name, the bank's payment notice and the proof of payment.</Li>
          </List>
          <P>We use this to prepare your order and tell you about it, to keep your layby, return or credit, to match payments with sales, to deliver online orders, and to send offers if you agreed.</P>
          <P>Shop staff type your name and number in when you order. The box for offers is already ticked; tell the assistant if you do not want them, and it is unticked.</P>
        </Part>

        <Part title="3. What we keep about staff">
          <List>
            <Li>Your name, username, role, shop and what you may open. A manager makes the account; you sign in with a username and PIN.</Li>
            <Li>The work you record in the app, such as stock moves, counts, card slips and shop changes, with your account and the time, and for some of them the device.</Li>
            <Li>If your account uses a device code: the kind of device, its browser details and when it was last used. To stop guessing, a scrambled form of the internet address is kept with the tries.</Li>
            <Li>If you switch on order alerts in the web version: a delivery address for alerts to that device. It is removed when you sign out.</Li>
          </List>
          <P>We use this to let you in, to show you what your work needs, and to see who did what and when.</P>
        </Part>

        <Part title="4. Camera, photos and microphone">
          <List>
            <Li>Barcodes and QR codes are read on the phone.</Li>
            <Li>To read a shoe label, the picture is sent to our server and to Google, which reads the words. Label photos can also be saved with the product.</Li>
            <Li>Product photos and videos, and photos of card slips, are saved on our server. Product photos can be opened by anyone who has their web address.</Li>
            <Li>The microphone is used only while a product video is recorded.</Li>
          </List>
        </Part>

        <Part title="5. Face ID and fingerprint">
          <P>In the phone app you can choose to unlock with Face ID, Touch ID or your fingerprint. Your phone does the check and tells the app only whether it worked. The app never receives your face or fingerprint, and nothing about it goes to our server. Your phone keeps your account's number and your choice, on or off.</P>
        </Part>

        <Part title="6. What stays on the phone">
          <P>Your sign-in, your settings, work that is still waiting to be sent, and, where the offline copy is switched on, a copy of shop records. That copy includes orders and customers' names and numbers. Signing out ends your access in the app but does not erase the offline copy; removing the app does.</P>
        </Part>

        <Part title="7. Who else receives it">
          <List>
            <Li>Google Firebase stores the app's data and runs our server. The database is in Europe; a few server functions run in the United States.</Li>
            <Li>Meta (WhatsApp) receives your phone number and the message we send you: your name, order number and product, a layby reminder, or your store credit and customer code.</Li>
            <Li>Google (Gemini and Cloud Vision) reads labels and card slips and works on product photos. Anthropic reads a card slip when Google cannot, and helps to plan stock.</Li>
            <Li>OpenAI and Photoroom work on product photos. OpenAI or ElevenLabs makes the spoken order numbers for the shop's screens.</Li>
            <Li>The Courier Guy receives the name, phone number and address for an online delivery. Our online shop runs on Shopify.</Li>
          </List>
          <P>The app has no advertising and no tracking code, and does not read your location or your contacts.</P>
        </Part>

        <Part title="8. How long we keep it">
          <P>The words read from a label are deleted after 90 days. Orders, customer records, laybys, returns, payment records and work records are not deleted by themselves. <Gap>how long these are kept</Gap></P>
        </Part>

        <Part title="9. Your choices">
          <List>
            <Li>No more offers: tell any of our shops, and we switch them off for your number. Messages about your own orders, laybys and store credit are still sent.</Li>
            <Li>To see, correct or remove your details, use the contact in part 1. There is no button for it in the app; we do it by hand.</Li>
            <Li>Staff: an owner can delete your account, which removes your sign-in and your staff record. Records of work already done stay.</Li>
          </List>
        </Part>

        <Part title="10. How it is protected">
          <P>The app and our server talk over an encrypted connection. Staff must sign in, and a manager sets what each account may open in the app.</P>
        </Part>
      </div>
    </div>
  );
}
