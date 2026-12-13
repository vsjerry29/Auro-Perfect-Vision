import React from "react";
import { getEffectiveBlogPosts } from "@/lib/server/cms";
import { BlogsListingView } from "@/components/blogs/blogs-listing-view";

export const dynamic = "force-dynamic";

export default async function BlogsListingPage() {
  const publishedBlogs = await getEffectiveBlogPosts(false); // published only

  return <BlogsListingView initialBlogs={publishedBlogs} />;
}
