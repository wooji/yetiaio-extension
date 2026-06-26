import type { FeeEstimate, ProfitResult } from './types';

export function calcProfit(
  costPrice: number,
  salePrice: number,
  fees: FeeEstimate,
  storageFee = 0,
): ProfitResult {
  const totalFees = fees.referralFee + fees.fulfillmentFee + storageFee;
  const profit = salePrice - costPrice - totalFees;
  const roi = costPrice > 0 ? (profit / costPrice) * 100 : 0;
  const margin = salePrice > 0 ? (profit / salePrice) * 100 : 0;
  const breakeven = costPrice + totalFees;
  const maxCost = salePrice - totalFees;
  const estimatedPayout = salePrice - fees.referralFee - fees.fulfillmentFee;

  return { profit, roi, totalFees, margin, breakeven, maxCost, estimatedPayout };
}

export function bsrToEstSales(bsr: number, category: string): number {
  // Category-specific BSR→monthly sales lookup tables
  // Source: Jungle Scout / Helium 10 BSR charts for US marketplace
  const cat = category.toLowerCase().replace(/_/g, ' ');

  let brackets: number[];
  let rates: number[];

  if (cat.includes('toy') || cat.includes('game')) {
    brackets = [100,500,1000,3000,5000,10000,20000,50000,100000,200000,500000];
    rates    = [6000,2000,1200,600,350,200,120,50,20,8,2];
  } else if (cat.includes('sport') || cat.includes('outdoor')) {
    brackets = [100,500,1000,3000,5000,10000,20000,50000,100000,200000,500000];
    rates    = [4500,1500,900,450,260,150,90,40,15,6,1];
  } else if (cat.includes('home') || cat.includes('kitchen')) {
    brackets = [100,500,1000,3000,5000,10000,20000,50000,100000,200000,500000];
    rates    = [5000,1800,1000,500,300,170,100,45,18,7,2];
  } else if (cat.includes('electronic') || cat.includes('computer') || cat.includes('cell')) {
    brackets = [100,500,1000,3000,5000,10000,20000,50000,100000,200000,500000];
    rates    = [3000,1000,600,300,180,100,60,25,10,4,1];
  } else if (cat.includes('clothing') || cat.includes('shoe') || cat.includes('jewel')) {
    brackets = [100,500,1000,5000,10000,50000,100000,500000,1000000];
    rates    = [8000,3000,1800,700,400,100,40,8,2];
  } else if (cat.includes('health') || cat.includes('beauty') || cat.includes('personal')) {
    brackets = [100,500,1000,3000,5000,10000,20000,50000,100000,200000,500000];
    rates    = [5500,2000,1200,600,350,200,110,45,18,7,2];
  } else if (cat.includes('book')) {
    brackets = [100,500,1000,5000,10000,50000,100000,500000,1000000];
    rates    = [3000,1000,500,150,80,20,8,2,1];
  } else {
    // default
    brackets = [100,500,1000,3000,5000,10000,20000,50000,100000,200000,500000];
    rates    = [4000,1500,900,450,260,150,90,40,15,6,1];
  }

  for (let i = 0; i < brackets.length; i++) {
    if (bsr <= brackets[i]) return rates[i];
  }
  return Math.max(1, Math.round(rates[rates.length - 1] * (brackets[brackets.length - 1] / bsr)));
}

export function bsrTopPercent(bsr: number, categoryTotal: number): number {
  return (bsr / categoryTotal) * 100;
}

export function parseProxyLine(line: string) {
  const parts = line.trim().split(':');
  if (parts.length !== 4) return null;
  const [host, portStr, user, pass] = parts;
  const port = parseInt(portStr, 10);
  if (!host || isNaN(port) || !user || !pass) return null;
  return { host, port, user, pass };
}
