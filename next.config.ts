import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    // Only known CDNs; scraped URLs are additionally validated before storing.
    remotePatterns: [
      { protocol: "https", hostname: "www.metacritic.com", pathname: "/a/img/**" },
      // Trailer thumbnails (Metacritic videos are hosted on JW Player).
      { protocol: "https", hostname: "assets-jpcust.jwpsrv.com", pathname: "/thumbnails/**" },
      // Let's play thumbnails, built from a validated video id.
      { protocol: "https", hostname: "i.ytimg.com", pathname: "/vi/**" },
    ],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default withWorkflow(nextConfig);
