//
//  BCH.hpp
//  visioncamera
//
//  Created by 한승훈 on 2/4/26.
//

#ifndef BCH_hpp
#define BCH_hpp

#include <stdio.h>
#include <vector>
#include <iostream>
#include <string>
#include <cmath>
#include <stdexcept>

class BCH{
public:
  static constexpr int kDefaultT = 63;
  static constexpr int kLegacyT = 8;
  BCH(int t = kDefaultT);

  // s[0]은 더미 값이므로 저장된 신드롬의 길이는 2t + 1입니다.
  static int strengthForSize(std::size_t count) {
    if (count == 2 * kDefaultT + 1) return kDefaultT;
    if (count == 2 * kLegacyT + 1) return kLegacyT;
    throw std::invalid_argument("Invalid BCH syndrome count");
  }
  
  // calculate syndrome
  std::vector<int> compute_syndrome(const std::vector<unsigned char>& data);
  
  // recover s to origin input data w
  std::vector<unsigned char> recover(const std::vector<unsigned char>& noisy_data, const std::vector<int>& saved_syndromes);
  
private:
  int m, n, t;
  std::vector<int> alpha_to;
  std::vector<int> index_of;
  
  void init_galois();
  int gf_mul(int a, int b);
  int gf_inv(int a);
};

#endif /* BCH_hpp */
