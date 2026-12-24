// Copyright 2026 NovaTech. All rights reserved.
// Use of this source code is governed by a BSD-style license that can be
// found in the LICENSE file.

#ifndef CONTENT_PUBLIC_BROWSER_ORBIT_CONTAINER_STORAGE_H_
#define CONTENT_PUBLIC_BROWSER_ORBIT_CONTAINER_STORAGE_H_

#include <string_view>

#include "content/public/browser/storage_partition_config.h"

namespace content {

// Orbit's containers are storage partitions whose domain is this prefix and
// the container's id. See chrome/browser/orbit_containers/containers.h.
inline constexpr std::string_view kOrbitContainerPrefix = "orbit-container-";

inline bool IsOrbitContainer(const StoragePartitionConfig& storage) {
  return storage.partition_domain().starts_with(kOrbitContainerPrefix);
}

}  // namespace content

#endif  // CONTENT_PUBLIC_BROWSER_ORBIT_CONTAINER_STORAGE_H_
