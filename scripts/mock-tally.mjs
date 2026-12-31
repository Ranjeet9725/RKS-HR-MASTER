// Mock TallyPrime server for testing "live post" safely (never use the real Tally while testing).
// Run: npm run mock:tally   then set Tally URL = http://localhost:9900 in Integrations.
// Every import gets a CREATED=1 response; add "?fail=1" to the URL to simulate a Tally error.
import http from "node:http";

const PORT = Number(process.env.MOCK_TALLY_PORT || 9900);
let count = 0;

http
  .createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (body.includes("List of Companies")) {
        // read-only "which companies are open" request used by the Tally Connector
        console.log(`[${new Date().toLocaleTimeString()}] company list asked`);
        res.writeHead(200, { "content-type": "text/xml" });
        return res.end(`<ENVELOPE><BODY><DATA><COLLECTION><COMPANY NAME="Mock Company Pvt Ltd"><NAME>Mock Company Pvt Ltd</NAME></COMPANY></COLLECTION></DATA></BODY></ENVELOPE>`);
      }
      const fail = (req.url || "").includes("fail=1");
      const vouchers = (body.match(/<VOUCHER\b/g) || []).length;
      count += vouchers;
      const ts = new Date().toLocaleTimeString();
      console.log(`[${ts}] ${req.method} ${req.url} - ${vouchers} voucher(s)${fail ? " -> simulated ERROR" : ""}`);
      res.writeHead(200, { "content-type": "text/xml" });
      res.end(
        fail
          ? `<RESPONSE><CREATED>0</CREATED><ALTERED>0</ALTERED><ERRORS>1</ERRORS><LINEERROR>Ledger 'Salary Payable' does not exist (mock)</LINEERROR></RESPONSE>`
          : `<RESPONSE><CREATED>${vouchers}</CREATED><ALTERED>0</ALTERED><DELETED>0</DELETED><LASTVCHID>${count}</LASTVCHID><ERRORS>0</ERRORS></RESPONSE>`,
      );
    });
  })
  .listen(PORT, () => console.log(`Mock Tally listening on http://localhost:${PORT} (not a real Tally - safe for testing)`));
